/**
 * "Arrange the images visually" step: one JSON file with a small copy of every
 * image as a data URL. Offered after both image flows (web and folder).
 *
 * File format:
 * {"format": "image-data-urls/1", "image_size": 256, "count": 2,
 *  "images": [{"name": "a.jpg", "data": "data:image/jpeg;base64,...",
 *              "metadata": {"account": "ana", "date": "2026-12-24", ...}}, ...]}
 * "metadata" holds every column of the uploaded table, and is left out when there is none.
 */

/**
 * Resizes images in background workers, several at a time.
 * Falls back to Utils.resizeForNetwork where workers or a format are not supported.
 */
class ImageResizer {

    constructor() {
        this.workers = [];
        this.waiting = [];
        this.nextId = 0;
        this.jobs = new Map();
        const canUseWorkers = typeof Worker !== 'undefined'
            && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined';
        const cores = navigator.hardwareConcurrency || 2;
        this.size = Math.max(2, Math.min(6, cores - 1));
        if (!canUseWorkers) return;
        try {
            this.scriptUrl = URL.createObjectURL(
                new Blob([`onmessage = ${ImageResizer.workerCode}`], {type: 'text/javascript'}));
            for (let i = 0; i < this.size; i++) {
                const worker = new Worker(this.scriptUrl);
                worker.onmessage = e => this.settle(e.data.id, e.data);
                worker.onerror = () => this.dropWorkers();
                this.workers.push({worker, load: 0});
            }
        } catch (e) {
            this.workers = [];
        }
    }

    /** Runs inside the worker. Same output as Utils.resizeForNetwork. */
    static async workerCode(event) {
        const {id, blob, maxSize} = event.data;
        try {
            const bitmap = await createImageBitmap(blob);
            const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
            const canvas = new OffscreenCanvas(
                Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            const small = await canvas.convertToBlob({type: 'image/jpeg', quality: 0.82});
            postMessage({id, dataUrl: new FileReaderSync().readAsDataURL(small)});
        } catch (error) {
            postMessage({id, error: String(error)});
        }
    }

    /** Workers failed (e.g. blocked by the browser): their jobs continue on the page */
    dropWorkers() {
        this.workers.forEach(w => w.worker.terminate());
        this.workers = [];
        [...this.jobs.keys()].forEach(id => this.settle(id, {error: 'worker'}));
    }

    settle(id, result) {
        const job = this.jobs.get(id);
        if (!job) return;
        this.jobs.delete(id);
        if (job.slot) job.slot.load--;
        job.done(result);
    }

    async resize(blob, maxSize) {
        if (this.workers.length) {
            const slot = this.workers.reduce((a, b) => (b.load < a.load ? b : a));
            const result = await new Promise(done => {
                const id = this.nextId++;
                slot.load++;
                this.jobs.set(id, {slot, done});
                slot.worker.postMessage({id, blob, maxSize});
            });
            if (result.dataUrl) return result.dataUrl;
        }
        return Utils.resizeForNetwork(blob, maxSize);
    }

    close() {
        this.workers.forEach(w => w.worker.terminate());
        this.workers = [];
        if (this.scriptUrl) URL.revokeObjectURL(this.scriptUrl);
    }
}

class JsonWidget extends BaseWidgetClass {

    constructor(elementId, parent) {
        super(elementId, parent);
        this.source = null;
        this.run = 0;
        this.initEvents();
    }

    initEvents() {
        document.getElementById('jsonBtn').addEventListener('click', () => this.download());
        this.element.querySelectorAll('input[name="jsonSize"]').forEach(input =>
            input.addEventListener('change', () => { this.report(''); })
        );
    }

    reset() {
        this.run++; // stops a file that is still being made
        this.source = null;
        this.setBusy(false);
        this.report('');
        document.getElementById('readySummary').textContent = '';
    }

    /** Called when one of the two image flows has finished */
    setSource(dataSource) {
        this.reset();
        this.source = dataSource;
        const ready = this.rows().length;
        const seen = dataSource.data.filter(r => r.inm_status && r.inm_status !== 'empty').length;
        this.updateSummary(ready, seen - ready);
        this.updateEstimates(ready);
        document.getElementById('jsonBtn').disabled = !ready;
    }

    /** Rows whose image was downloaded or read */
    rows() {
        return this.source ? this.source.data.filter(r => r.inm_status === 'success') : [];
    }

    /**
     * Columns that go into "metadata": all of them, except the small preview image,
     * because "data" already holds a better copy. None for a folder without a table.
     */
    metadataColumns() {
        const names = allColumns(this.source.data).filter(name => name !== 'inm_imgdataurl');
        return names.some(name => !name.startsWith('inm_')) ? names : [];
    }

    updateSummary(ready, failed) {
        const n = v => v.toLocaleString('en-GB');
        const summary = document.getElementById('readySummary');
        const strong = document.createElement('strong');
        strong.textContent = `${n(ready)} ${ready === 1 ? 'image' : 'images'} ready`;
        summary.replaceChildren(strong, failed ? ` · ${n(failed)} failed, see the log below` : '');
    }

    /** Average file size (KB) and opening time (ms) per image, by size in pixels */
    static get COST() {
        return {512: {kb: 62, ms: 3}, 256: {kb: 24, ms: 1.3}, 128: {kb: 9, ms: 0.7}};
    }

    updateEstimates(count) {
        this.element.querySelectorAll('input[name="jsonSize"]').forEach(input => {
            const cost = JsonWidget.COST[input.value];
            const mb = Math.max(1, Math.round(count * cost.kb / 1024));
            const seconds = Math.max(1, Math.ceil(count * cost.ms / 1000));
            input.closest('label').querySelector('.json-cost').textContent =
                `about ${mb} MB · opens in about ${seconds} second${seconds === 1 ? '' : 's'}`;
        });
        const large = count > JsonWidget.LAB_LIMIT;
        const suggested = large ? '128' : '256';
        this.element.querySelectorAll('input[name="jsonSize"]').forEach(input => {
            input.checked = input.value === suggested;
            input.closest('label').querySelector('.suggested').hidden = input.value !== suggested;
        });
        const note = document.getElementById('jsonLimitNote');
        note.hidden = !large;
        note.textContent = `Collective Image Lab opens the first ${JsonWidget.LAB_LIMIT.toLocaleString('en-GB')} images of a file.`;
    }

    report(text) {
        document.getElementById('jsonReport').textContent = text;
    }

    setBusy(busy) {
        document.getElementById('jsonBtn').disabled = busy;
        this.element.querySelectorAll('input[name="jsonSize"]').forEach(input => { input.disabled = busy; });
    }

    async download() {
        const run = ++this.run;
        const size = Number(this.element.querySelector('input[name="jsonSize"]:checked').value);
        const source = this.source;
        const rows = this.rows();
        const columns = this.metadataColumns();
        const images = new Array(rows.length);
        const resizer = new ImageResizer();
        let next = 0, done = 0, failed = 0;

        this.setBusy(true);
        const n = v => v.toLocaleString('en-GB');
        const step = async () => {
            while (next < rows.length && run === this.run) {
                const i = next++;
                const row = rows[i];
                try {
                    const blob = await source.fullSizeImage(row);
                    if (!blob) throw Error('The image is no longer available.');
                    // As text, one record at a time: a single string for a whole collection can be too long
                    const record = {
                        name: row.inm_filename || `image_${i + 1}`,
                        data: await resizer.resize(blob, size)
                    };
                    if (columns.length) {
                        record.metadata = Object.fromEntries(columns.map(name => [name, row[name] ?? '']));
                    }
                    images[i] = JSON.stringify(record);
                } catch (error) {
                    failed++;
                    this.events.emit('app:log:add', Utils.createLogEntry('error',
                        `Not in the JSON file: ${row.inm_filename || 'image ' + (i + 1)}`, {}));
                }
                done++;
                if (run === this.run && (done % 10 === 0 || done === rows.length)) {
                    this.report(`Making the file… ${n(done)} of ${n(rows.length)}`);
                }
            }
        };

        try {
            await Promise.all(Array.from({length: resizer.size * 2}, step));
            if (run !== this.run) return;

            const records = images.filter(Boolean);
            if (!records.length) throw Error('No image could be read.');
            const parts = [`{"format":"image-data-urls/1","image_size":${size},"count":${records.length},"images":[\n`];
            records.forEach((record, i) => parts.push(i ? ',\n' : '', record));
            parts.push('\n]}\n');
            const file = new Blob(parts, {type: 'application/json'});
            saveAs(file, `imgnetmaker-images-${size}px.json`);
            this.report(`Done: ${n(records.length)} images, ${Math.max(0.1, file.size / 1048576).toFixed(1)} MB`
                + (failed ? ` · ${n(failed)} could not be read, see the log` : ''));
        } catch (error) {
            if (run !== this.run) return;
            this.report('Could not make the file. ' + error.message);
        } finally {
            resizer.close();
            if (run === this.run) this.setBusy(false);
        }
    }
}

JsonWidget.LAB_LIMIT = 3000;
