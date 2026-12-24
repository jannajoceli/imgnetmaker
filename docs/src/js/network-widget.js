/**
 * "Network building" step.
 *
 * Works in three ways:
 * - After "CSV → Images": the rows already carry the metadata, so users only pick columns.
 * - After "Image folder → Data URLs": users can attach a metadata CSV; it is matched
 *   to the image filenames here, so no spreadsheet joining is needed.
 * - On its own (mode=network): users upload any CSV or JSON with one row per image
 *   (e.g. an earlier ImgNetMaker output, or a file made with their own code) and
 *   choose which column holds the image.
 */
class NetworkWidget extends BaseWidgetClass {

    constructor(elementId, parent) {
        super(elementId, parent);
        this.source = null;
        this.metaRows = null;
        this.joinedRows = null;
        this.standaloneRows = null;
        this.initEvents();
    }

    initEvents() {
        document.getElementById('networkDataFile').addEventListener(
            'change', (e) => this.loadStandalone(e.target)
        );
        document.getElementById('networkMetaFile').addEventListener(
            'change', (e) => this.loadMetadata(e.target)
        );
        document.getElementById('networkMetaColumn').addEventListener(
            'change', () => this.joinMetadata()
        );
        document.getElementById('networkImageColumn').addEventListener(
            'change', () => this.renderColumns()
        );
        document.getElementById('networkNameColumn').addEventListener(
            'change', () => this.renderColumns()
        );
        document.getElementById('networkLiteBtn').addEventListener(
            'click', () => this.download('gephi-lite')
        );
        document.getElementById('networkGexfBtn').addEventListener(
            'click', () => this.download('gexf')
        );
        document.getElementById('networkColumns').addEventListener(
            'change', () => this.updateButtons()
        );
        document.getElementById('networkLabelColumn').addEventListener('change', () => {
            document.querySelector('input[name="networkLabel"][value="column"]').checked = true;
        });
        document.getElementById('networkAttrAll').addEventListener('click', e => { e.preventDefault(); this.setAllAttributes(true); });
        document.getElementById('networkAttrNone').addEventListener('click', e => { e.preventDefault(); this.setAllAttributes(false); });
        document.querySelectorAll('input[name="networkSize"]').forEach(input =>
            input.addEventListener('change', () => this.updateSizeInfo())
        );
    }

    reset() {
        this.source = null;
        this.metaRows = null;
        this.joinedRows = null;
        this.standaloneRows = null;
        document.getElementById('networkMetaFile').value = '';
        document.getElementById('networkMetaName').textContent = '';
        document.getElementById('networkMetaColumn').innerHTML = '';
        document.getElementById('networkMetaColumnWrapper').classList.add('hide');
        document.getElementById('networkMetaReport').textContent = '';
        document.getElementById('networkImageColumn').innerHTML = '';
        document.getElementById('networkNameColumn').innerHTML = '';
        document.getElementById('networkColumns').innerHTML = '';
        document.getElementById('networkReport').textContent = '';
        document.getElementById('networkSizeRow').classList.add('hide');
        this.sizedCache = {};
    }

    /**
     * Called when one of the two image flows has finished
     */
    setSource(dataSource) {
        this.reset();
        this.source = dataSource;
        this.renderColumns();
        this.initSizes();
    }

    // ----------------------------------------------------------------
    // Image size in the network file
    // ----------------------------------------------------------------

    /** Number of rows that have an image */
    imageCount() {
        return this.rows().filter(r => r.inm_imgdataurl || r.fileobject).length;
    }

    static suggestedSize(count) {
        return count <= 3000 ? 256 : (count <= 10000 ? 128 : 64);
    }

    /** Shown after the two image flows, where the full-size images are available */
    initSizes() {
        const row = document.getElementById('networkSizeRow');
        row.classList.remove('hide');
        const suggested = NetworkWidget.suggestedSize(this.imageCount());
        row.querySelectorAll('.suggested').forEach(el => el.remove());
        row.querySelectorAll('input[name="networkSize"]').forEach(input => {
            const isSuggested = Number(input.value) === suggested;
            input.checked = isSuggested;
            if (isSuggested) {
                const badge = document.createElement('span');
                badge.className = 'suggested';
                badge.textContent = 'Suggested';
                input.parentElement.appendChild(badge);
            }
        });
        this.updateSizeInfo();
    }

    selectedSize() {
        const row = document.getElementById('networkSizeRow');
        if (row.classList.contains('hide')) return null;
        const checked = row.querySelector('input[name="networkSize"]:checked');
        return checked ? Number(checked.value) : null;
    }

    updateSizeInfo() {
        const size = this.selectedSize();
        const info = document.getElementById('networkSizeInfo');
        if (!size) { info.textContent = ''; return; }
        const count = this.imageCount();
        const kb = {256: 24, 128: 9, 64: 3}[size];
        const mb = Math.max(1, Math.round(count * kb / 1024));
        const suggested = NetworkWidget.suggestedSize(count);
        let text = `${count.toLocaleString('en-GB')} images at ${size} px: about ${mb} MB. ` +
            'Made from your full-size images, so you can pick another size and download again.';
        if (size > suggested) text += ` This may be slow to open in Gephi Lite; ${suggested} px is suggested.`;
        info.textContent = text;
    }

    /**
     * Copies of the rows whose data URLs are remade at the chosen size from the
     * full-size images. Rows without a full-size image keep their data URL.
     */
    async sizedRows(rows, size) {
        if (!this.sizedCache) this.sizedCache = {};
        const cache = this.sizedCache[size] || (this.sizedCache[size] = new Map());
        const report = document.getElementById('networkReport');
        const out = [];
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const copy = Object.assign({}, row);
            const key = row.inm_filename || ('row' + i);
            try {
                if (cache.has(key)) {
                    copy.inm_imgdataurl = cache.get(key);
                } else {
                    const blob = await this.source.fullSizeImage(row);
                    if (blob) {
                        copy.inm_imgdataurl = await Utils.resizeForNetwork(blob, size);
                        cache.set(key, copy.inm_imgdataurl);
                    }
                }
            } catch (e) {
                // Keep the existing small data URL
            }
            out.push(copy);
            if (i % 50 === 0) {
                report.textContent = `Making ${size} px images… ${i + 1} / ${rows.length}`;
                await new Promise(r => setTimeout(r, 0));
            }
        }
        return out;
    }

    /**
     * Rows used for building. In standalone mode, the chosen image and name
     * columns are mapped onto ImgNetMaker's own fields (inm_imgdataurl, inm_filename).
     */
    rows() {
        if (this.standaloneRows) {
            const imageCol = document.getElementById('networkImageColumn').value;
            const nameCol = document.getElementById('networkNameColumn').value;
            return this.standaloneRows.map((row, i) => {
                const mapped = Object.assign({}, row);
                const image = imageCol ? row[imageCol] : '';
                if (imageCol) mapped.inm_imgdataurl = image ? String(image).trim() : '';
                let name = nameCol ? row[nameCol] : '';
                if (!name && image && !String(image).startsWith('data:')) {
                    name = NetworkWidget.nameFromUrl(String(image));
                }
                mapped.inm_filename = name ? String(name).trim() : `image_${i + 1}`;
                return mapped;
            });
        }
        if (this.joinedRows) return this.joinedRows;
        return this.source ? this.source.data : [];
    }

    static nameFromUrl(url) {
        try {
            const path = new URL(url).pathname;
            return decodeURIComponent(path.split('/').filter(p => p).pop() || '');
        } catch (e) {
            return url.split(/[\\/]/).pop().split('?')[0];
        }
    }

    // ----------------------------------------------------------------
    // Standalone: CSV or JSON in, network out
    // ----------------------------------------------------------------

    loadStandalone(input) {
        if (!input.files.length) return;
        const file = input.files[0];
        document.getElementById('networkDataName').textContent = file.name;
        input.value = '';

        const done = (rows) => {
            try {
                if (!rows.length) throw Error('No rows found in the file.');
                this.reset();
                this.standaloneRows = rows;
                document.getElementById('networkSizeRow').classList.add('hide');
                this.fillImageSelectors(rows);
                this.renderColumns();

                const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
                this.parent.tableWidget.showData({headers, rows});
                this.parent.clearStage();
                this.parent.setStage('network');
                this.parent.setStage('source-csv');
            } catch (error) {
                this.log('Could not read the file', error);
            }
        };

        if (/\.json$/i.test(file.name) || file.type === 'application/json') {
            file.text()
                .then(text => done(NetworkWidget.rowsFromJson(JSON.parse(text))))
                .catch(error => this.log('Could not read the JSON file', error));
        } else {
            Utils.parseTable(file, {header: true, skipEmptyLines: true})
                .then(results => done(results.data))
                .catch(error => this.log('Could not read the file', error));
        }
    }

    /**
     * Accepts an array of records, or an object holding one
     * (e.g. {"data": [...]}, {"items": [...]}, {"nodes": [...]}).
     * Lists inside a record become "a;b;c" so they can be split into values.
     */
    static rowsFromJson(json) {
        let records = Array.isArray(json) ? json : null;
        if (!records && json && typeof json === 'object') {
            records = Object.values(json).find(v => Array.isArray(v) && v.length && typeof v[0] === 'object');
        }
        if (!records) throw Error('Expected a list of records, e.g. [{"image": "...", "hashtags": [...]}, ...]');

        // Nested fields become dotted columns: {"author": {"name": "ana"}} -> "author.name"
        const flatten = (obj, prefix, row, depth) => {
            Object.entries(obj).forEach(([k, v]) => {
                const key = prefix ? `${prefix}.${k}` : k;
                if (Array.isArray(v)) {
                    row[key] = v.map(x => (x && typeof x === 'object') ? JSON.stringify(x) : String(x)).join(';');
                } else if (v && typeof v === 'object') {
                    if (depth < 3) flatten(v, key, row, depth + 1);
                    else row[key] = JSON.stringify(v);
                } else if (v !== undefined && v !== null) {
                    row[key] = v;
                }
            });
            return row;
        };
        // ImgNetMaker's own JSON file: its metadata columns keep their original names
        if (/^image-data-urls/.test(json.format || '')) {
            return records.map(r => ({...r.metadata, inm_filename: r.name, inm_imgdataurl: r.data}));
        }
        return records.filter(r => r && typeof r === 'object').map(r => flatten(r, '', {}, 0));
    }

    fillImageSelectors(rows) {
        const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
        const sample = (col) => rows.slice(0, 50).map(r => r[col]).filter(v => v !== undefined && v !== '');
        const looksLikeImage = (col) => sample(col).length > 0 && sample(col).every(v =>
            /^data:image\//i.test(v) || /^https?:\/\/\S+$/i.test(v));

        let imageGuess = headers.includes('inm_imgdataurl') ? 'inm_imgdataurl'
            : headers.find(h => sample(h).some(v => /^data:image\//i.test(v)))
            || headers.find(h => /image|img|photo|thumb|media/i.test(h) && looksLikeImage(h))
            || headers.find(looksLikeImage) || '';

        let nameGuess = headers.includes('inm_filename') ? 'inm_filename'
            : headers.find(h => /file.?name|filename|image.?id|^id$|_id$/i.test(h) && h !== imageGuess)
            || (imageGuess === 'data' && headers.includes('name') ? 'name' : ''); // ImgNetMaker's JSON file

        const fill = (id, guess, emptyLabel) => {
            const select = document.getElementById(id);
            select.innerHTML = '';
            const none = document.createElement('option');
            none.value = '';
            none.textContent = emptyLabel;
            select.appendChild(none);
            headers.forEach(h => {
                const option = document.createElement('option');
                option.value = h;
                option.textContent = h;
                select.appendChild(option);
            });
            select.value = guess;
        };
        fill('networkImageColumn', imageGuess, '(no images)');
        fill('networkNameColumn', nameGuess, '(take it from the image URL / row number)');
    }

    // ----------------------------------------------------------------
    // Shared: columns, metadata join, export
    // ----------------------------------------------------------------

    renderColumns() {
        const container = document.getElementById('networkColumns');
        const previous = new Set(this.selectedColumns());
        container.innerHTML = '';

        const imageCol = document.getElementById('networkImageColumn').value;
        const rows = this.rows();
        const columns = new Set();
        rows.forEach(r => Object.keys(r).forEach(k => {
            if ((!k.startsWith('inm_') || k === 'inm_youtube_shape') && k !== 'fileobject' && k !== imageCol) columns.add(k);
        }));

        if (!columns.size) {
            const hint = document.createElement('span');
            hint.className = 'network-hint';
            hint.textContent = 'No metadata columns yet. Add a metadata CSV to connect the images.';
            container.appendChild(hint);
        }

        columns.forEach(col => {
            const label = document.createElement('label');
            label.className = 'network-column';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.value = col;
            box.checked = previous.has(col);
            const sample = rows.map(r => r[col]).find(v => v !== undefined && v !== null && String(v).trim() !== '');
            label.title = sample ? `e.g. ${String(sample).slice(0, 80)}` : 'empty column';
            label.appendChild(box);
            label.appendChild(document.createTextNode(' ' + col));
            container.appendChild(label);
        });

        // Columns offered as attributes on image nodes (none chosen by default)
        const attrBox = document.getElementById('networkAttrColumns');
        const previousAttrs = new Set(this.selectedAttributes());
        attrBox.innerHTML = '';
        columns.forEach(col => {
            const label = document.createElement('label');
            label.className = 'network-column';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.value = col;
            box.checked = previousAttrs.has(col);
            box.addEventListener('change', () => this.updateAttrCount());
            const type = NetworkBuilder.fieldType(rows.map(r => r[col]));
            const tag = document.createElement('span');
            tag.className = 'network-type-tag';
            tag.textContent = type;
            label.appendChild(box);
            label.appendChild(document.createTextNode(' ' + col + ' '));
            label.appendChild(tag);
            attrBox.appendChild(label);
        });
        this.updateAttrCount();

        // Columns offered for image labels
        const labelSelect = document.getElementById('networkLabelColumn');
        const previousLabel = labelSelect.value;
        labelSelect.innerHTML = '';
        columns.forEach(col => {
            const option = document.createElement('option');
            option.value = col;
            option.textContent = col;
            labelSelect.appendChild(option);
        });
        if (columns.has(previousLabel)) labelSelect.value = previousLabel;
        document.getElementById('networkLabelColumnOption').classList.toggle('hide', !columns.size);

        this.updateButtons();
    }

    selectedAttributes() {
        return Array.from(document.querySelectorAll('#networkAttrColumns input:checked')).map(el => el.value);
    }

    updateAttrCount() {
        const all = document.querySelectorAll('#networkAttrColumns input').length;
        const n = this.selectedAttributes().length;
        document.getElementById('networkAttrCount').textContent =
            n ? `${n} of ${all} column${all === 1 ? '' : 's'} chosen` : 'No columns chosen';
    }

    setAllAttributes(on) {
        document.querySelectorAll('#networkAttrColumns input').forEach(el => { el.checked = on; });
        this.updateAttrCount();
    }

    imageLabelSettings() {
        const checked = document.querySelector('input[name="networkLabel"]:checked');
        const imageLabel = checked ? checked.value : 'none';
        return {imageLabel, labelColumn: document.getElementById('networkLabelColumn').value};
    }

    selectedColumns() {
        return Array.from(document.querySelectorAll('#networkColumns input:checked')).map(el => el.value);
    }

    updateButtons() {
        const disabled = this.selectedColumns().length === 0;
        document.getElementById('networkLiteBtn').disabled = disabled;
        document.getElementById('networkGexfBtn').disabled = disabled;
    }

    /**
     * Folder mode: read a metadata CSV and preselect the column that
     * matches the most image filenames.
     */
    loadMetadata(input) {
        if (!input.files.length || !this.source) return;
        const file = input.files[0];
        document.getElementById('networkMetaName').textContent = file.name;

        Utils.parseTable(file, {header: true, skipEmptyLines: true}).then((results) => {
                this.metaRows = results.data;
                const select = document.getElementById('networkMetaColumn');
                select.innerHTML = '';

                const imageKeys = new Set(this.source.data.map(r => NetworkBuilder.matchKey(r.inm_filename)));
                let best = null;
                let bestHits = -1;
                results.meta.fields.forEach(field => {
                    const hits = this.metaRows.filter(r => imageKeys.has(NetworkBuilder.matchKey(r[field]))).length;
                    if (hits > bestHits) {
                        best = field;
                        bestHits = hits;
                    }
                    const option = document.createElement('option');
                    option.value = field;
                    option.textContent = field;
                    select.appendChild(option);
                });
                if (best) select.value = best;
                document.getElementById('networkMetaColumnWrapper').classList.remove('hide');
                this.joinMetadata();
        }).catch((error) => this.log('Could not read the metadata file', error));
        input.value = '';
    }

    joinMetadata() {
        if (!this.metaRows || !this.source) return;
        const column = document.getElementById('networkMetaColumn').value;
        const result = NetworkBuilder.joinMetadata(this.source.data, this.metaRows, column);
        this.joinedRows = result.rows;

        const total = this.source.data.length;
        let report = `Matched ${result.matched} of ${total} images.`;
        if (result.unmatchedImages.length) {
            report += ` ${result.unmatchedImages.length} image(s) without metadata` +
                ` (e.g. ${result.unmatchedImages.slice(0, 3).join(', ')}).`;
        }
        if (result.unmatchedMeta.length) {
            report += ` ${result.unmatchedMeta.length} metadata row(s) without an image.`;
        }
        document.getElementById('networkMetaReport').textContent = report;
        this.renderColumns();
    }

    async download(format) {
        try {
            let rows = this.rows();
            const size = this.selectedSize();
            if (size && this.source && this.source.fullSizeImage) {
                rows = await this.sizedRows(rows, size);
            }
            const network = NetworkBuilder.build(rows, {
                columns: this.selectedColumns(),
                separator: document.getElementById('networkSeparator').value,
                mode: document.getElementById('networkMode').value,
                attributeColumns: this.selectedAttributes(),
                ...this.imageLabelSettings()
            });

            const s = network.stats;
            let report = `${s.images} images, ${s.values} metadata, ${s.edges} links.`;
            if (s.isolatedImages) report += ` ${s.isolatedImages} image(s) without links.`;
            document.getElementById('networkReport').textContent = report;

            if (format === 'gephi-lite') {
                const data = NetworkBuilder.toGephiLite(network, 'ImgNetMaker network');
                const blob = new Blob([JSON.stringify(data)], {type: 'application/json'});
                saveAs(blob, 'imgnetmaker-network-gephi-lite.json');
            } else {
                const gexf = NetworkBuilder.toGexf(network, document.getElementById('networkGexfThumbs').checked);
                const blob = new Blob([gexf], {type: 'application/xml'});
                saveAs(blob, 'imgnetmaker-network.gexf');
            }
        } catch (error) {
            document.getElementById('networkReport').textContent = error.message;
            this.log('Could not build the network', error);
        }
    }

    log(message, error) {
        this.events.emit('app:log:add', Utils.createLogEntry('error', message, {
            originalMessage: error && error.message,
            errorType: error && error.name
        }));
    }
}
