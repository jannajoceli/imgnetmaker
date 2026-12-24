/**
 * Model layer for the ImageNetMaker
 * Handles data operations, network requests, and file processing
 */

/**
 * Handles HTTP requests and network operations
 */
class RequestModule {

    constructor(events) {
        this.events = events;
        this.stopFlag = false;
    }

    uniqueFilename(nodeData) {
        const filename = Utils.generateUniqueFilename(nodeData.seed, nodeData.idx, this.usedFilenames);
        this.usedFilenames.add(filename);
        return filename;
    }

    /**
     * Processes a batch of image URLs
     * @param {BaseDataSource} dataSource
     * @param {Object} fetchSettings
     */
    async process(dataSource,  fetchSettings) {
        this.reset();

        this.trimShorts = fetchSettings.shorts !== 'keep';
        const nodes = dataSource.seeds(fetchSettings);
        if (fetchSettings.method === 'http' && nodes.some(n => Utils.isYoutubeThumbnail(n.seed))) {
            // Same columns in every row, so the column is always in the CSV
            nodes.forEach(n => { n.row.inm_youtube_shape = ''; });
        }

        let processed = 0;
        const total = nodes.length;

        this.events.emit('data:batch:start', fetchSettings);

        for (let i = 0; i < nodes.length; i++) {
            if (this.stopFlag) break;

            let nodeData = nodes[i];

            if (!nodeData.seed) {
                nodeData.status = 'empty';
                this.events.emit('data:node:update', nodeData)
            } else {
                try {
                    nodeData = await this.fetch(nodeData, fetchSettings.method);
                    nodeData.status = 'success';
                    this.events.emit('data:node:update', nodeData)
                } catch (error) {
                    nodeData.error = error;
                    nodeData.status = 'fail';
                    this.events.emit('data:node:error', nodeData)
                }
            }
            
            processed++;
            this.events.emit('data:progress:step', {current: processed, total: total});
        }

        this.events.emit('data:batch:finish', fetchSettings);
    }

    /**
     * Stops the current batch processing
     */
    stop() {
        this.stopFlag = true;
    }

    /**
     * Resets the stop flag for new processing
     */
    reset() {
        this.stopFlag = false;
        this.usedFilenames = new Set();
        this.corsBlockedHosts = new Set();
    }

    /**
     * Builds the proxy URL used when an image host blocks cross-origin requests (CORS).
     * wsrv.nl is the free, open-source images.weserv.nl service; it returns the image
     * with an Access-Control-Allow-Origin header. n=-1 keeps every frame of animated GIF/WebP.
     * To use your own proxy (e.g. a Cloudflare Worker), change PROXY_TEMPLATE.
     *
     * @param {String} url The original image URL
     * @returns {String}
     */
    static proxyUrl(url) {
        return RequestModule.PROXY_TEMPLATE.replace('{url}', encodeURIComponent(url));
    }

    /**
     * Fetches an image from a URL
     *
     * @param {Object} nodeData An object with node data
     * @param {String} method The fetch method to invoke
     * @returns {Object} nodeData with added properties
     */
    async fetch(nodeData, method) {
        if (method === 'thumbnail') {
            return this.fetchThumbnail(nodeData);
        }
        else if (method === 'http') {
            return this.fetchHttp(nodeData);
        }
    }

    /**
     * Fetches an image from a URL
     *
     * @param {Object} nodeData An object with the image URL in the seed property
     * @returns {Object} nodeData with added properties:
     *                          - filename
     *                          - raw
     *                          - thumbnail
     */
    async fetchHttp(nodeData) {
        // Candidate URLs, in order:
        // 1. preferred rewrites (https upgrade, RedNote's unsigned full-image URL)
        // 2. the URL as given
        // 3. platform-specific alternatives (e.g. Pinterest's 736x copy)
        const candidates = [...new Set([
            ...RequestModule.preferredUrls(nodeData.seed),
            nodeData.seed,
            ...RequestModule.alternativeUrls(nodeData.seed)
        ])];

        let response = null;
        let lastError = null;
        for (const url of candidates) {
            try {
                response = await this.fetchWithFallback(url, nodeData);
            } catch (error) {
                lastError = error;
                response = null;
                continue;
            }
            if (!response.ok) {
                lastError = new HTTPError(response);
                lastError.url = url; // report the image URL, not the proxy URL
                if (response.status === 429) break; // rate limited: don't hammer other variants
                continue;
            }

            let blob = await response.blob();
            if (Utils.isYoutubeThumbnail(url)) {
                try {
                    const short = await Utils.readShortsThumbnail(blob, this.trimShorts);
                    blob = short.blob;
                    nodeData.row.inm_youtube_shape = short.upright ? 'upright (Shorts)' : 'wide or square';
                } catch (error) { /* not readable: reported just below */ }
            }
            try {
                // Only accept files the browser can display (e.g. not HEIC in Chrome)
                nodeData.thumbnail = await Utils.createThumbnailFromBlob(blob);
            } catch (error) {
                lastError = new Error(`Downloaded file is not a readable image: ${url}`);
                continue;
            }
            nodeData.blob = blob;
            nodeData.filename = this.uniqueFilename(nodeData);
            return nodeData;
        }

        throw lastError || new NetworkError(nodeData.seed);
    }

    /**
     * Fetches a URL directly; if the host blocks cross-origin requests (CORS),
     * retries through the image proxy. Hosts that fail once are sent straight
     * to the proxy for the rest of the batch.
     *
     * @param {String} url
     * @param {Object} nodeData Receives fetchedVia ('direct' | 'proxy') and fetchedUrl
     * @returns {Response}
     */
    async fetchWithFallback(url, nodeData) {
        let host = '';
        try { host = new URL(url).hostname; } catch (e) { /* invalid URL: let fetch report it */ }

        if (!this.corsBlockedHosts.has(host)) {
            try {
                const response = await fetch(url);
                nodeData.fetchedVia = 'direct';
                nodeData.fetchedUrl = url;
                return response;
            }
            catch (error) {
                if (!(error instanceof TypeError)) throw error;
                // TypeError = network or CORS failure (e.g. i.pinimg.com sends no
                // Access-Control-Allow-Origin header). Remember the host, use the proxy.
                if (host) this.corsBlockedHosts.add(host);
            }
        }

        try {
            const response = await fetch(RequestModule.proxyUrl(url));
            nodeData.fetchedVia = 'proxy';
            nodeData.fetchedUrl = url;
            return response;
        }
        catch (error) {
            if (error instanceof TypeError) throw new NetworkError(url);
            throw error;
        }
    }

    /**
     * URLs to try before the one given.
     *
     * - http:// on an https page: browsers block the request (mixed content),
     *   so try https:// first.
     * - RedNote / Xiaohongshu (as exported by Zeeschuimer): image_urls are signed,
     *   expiring links on *.xhscdn.com (http://sns-webpic-qc.xhscdn.com/<time>/<signature>/<image id>!<style>)
     *   that refuse requests from other websites. The same image id is served without
     *   signature, with CORS, by ci.xiaohongshu.com; ?imageView2 converts it to JPEG
     *   (many originals are HEIC, which Chrome cannot display) at REDNOTE_WIDTH pixels wide.
     *
     * @param {String} url
     * @returns {String[]}
     */
    static preferredUrls(url) {
        const urls = [];
        let parsed;
        try { parsed = new URL(url); } catch (e) { return urls; }

        if (/(^|\.)xhscdn\.com$/i.test(parsed.hostname) && !/avatar/i.test(parsed.hostname)) {
            // Strip the optional <time>/<signature>/ prefix and the !<style> suffix
            const id = parsed.pathname
                .replace(/^\/\d{12}\/[0-9a-f]{32}\//i, '/')
                .replace(/!.*$/, '')
                .replace(/^\/+/, '');
            if (id) {
                const width = RequestModule.REDNOTE_WIDTH ? `${RequestModule.REDNOTE_WIDTH}/` : '';
                urls.push(`https://ci.xiaohongshu.com/${id}?imageView2/2/w/${width}format/jpg`);
            }
        }

        if (parsed.protocol === 'http:' && typeof location !== 'undefined' && location.protocol === 'https:') {
            urls.push('https:' + url.slice(5));
        }
        return urls;
    }

    /**
     * Platform-specific alternative URLs to try when the given one returns 404/403.
     *
     * Pinterest (as exported by Zeeschuimer / 4CAT): image_url is Pinterest's own
     * "orig" image (imageSpec_orig.url or images.orig.url) for pins captured from JSON,
     * or the <img src> thumbnail (often /236x/) for pins captured from page HTML.
     * Pinterest's CDN stores the same file name under several size folders
     * (originals, 736x, 564x, 474x, 236x, ...), but the "orig" copy is sometimes
     * missing, and the resized copies are JPEGs even when the original is a PNG.
     * So: try 736x with the same extension, then 736x and 564x as .jpg.
     * Add further platforms here as their URL syntax is mapped.
     *
     * @param {String} url
     * @returns {String[]}
     */
    static alternativeUrls(url) {
        const alts = [];
        const pin = /^(https?:\/\/i\.pinimg\.com\/)(?:originals|\d+x(?:\d+)?(?:_RS)?)(\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]+)(\.\w+)?(?:[?#].*)?$/i.exec(url || '');
        if (pin) {
            const [, base, path, ext = '.jpg'] = pin;
            const candidates = [
                `${base}736x${path}${ext}`,
                `${base}736x${path}.jpg`,
                `${base}564x${path}.jpg`
            ];
            for (const candidate of candidates) {
                if (candidate !== url && !alts.includes(candidate)) alts.push(candidate);
            }
        }
        // YouTube: older or smaller videos have no maxresdefault; hqdefault always exists
        const yt = /^(https?:\/\/i\d*\.ytimg\.com\/vi\/[\w-]+\/)(?:maxresdefault|sddefault)\.jpg/i.exec(url || '');
        if (yt) alts.push(`${yt[1]}hqdefault.jpg`);
        return alts;
    }

    /**
     * Fetches an image from a file
     *
     * @param {Object} nodeData An object with the file object in the seed property
     * @returns {Object} nodeData with added properties:
     *                          - thumbnail
     */
    async fetchThumbnail(nodeData) {
        nodeData.thumbnail = await Utils.createThumbnailFromFile(nodeData.seed);
        return nodeData;
    }

}

RequestModule.PROXY_TEMPLATE = 'https://wsrv.nl/?url={url}&n=-1';
// Maximum width of RedNote images in pixels (images are never enlarged).
// 1080 keeps files around 200 KB; set to 0 for full resolution (often 3000-4000 px, 1-2 MB each).
RequestModule.REDNOTE_WIDTH = 1080;

class HTTPError extends Error {
  constructor(response) {
    super(`Failed to fetch ${response.url}`);
    this.name = "HTTPError";
    this.statusCode = response.status;
    this.statusText = response.statusText;
    this.url = response.url;

    if (this.statusText === "") {
        if (this.statusCode === 429) {
            this.statusText = "Too many requests"
        }
    }
  }
}

class NetworkError extends Error {
  constructor(url) {
    super(`Failed to fetch ${url}`);
    this.name = "NetworkError";
    this.statusCode = '';
    this.statusText = 'Network or CORS error';
    this.url = url;
  }
}


class BaseDataSource {
    constructor(name, eventBus) {
        this.name = name;
        this.events = eventBus;
        this.data = [];
        this.headers = [];
        this.zip = null;

        this.clear();
    }

    clear() {
        this.zip = null;
        this.data = [];
        this.unsplitData = null;
        this.unsplitColumn = null;
        this.headers = ["inm_status","inm_imgdataurl","inm_filename"];
    }

    load() {
        return;
    }

    /**
     * Returns a list of seed node items
     *
     * @param {Object} fetchSettings An object with the key column
     * @returns {{seed: *, idx: *, row: *, source: *}[]}
     */
    seeds(fetchSettings = {}) {
        return this.data
            .map((row, index) => ({
                seed: row[fetchSettings.column], // A URL or a file object
                idx: index,
                row: row,
                source : this
            }));
    }

    update(nodeData) {
        try {
            const row = this.data[nodeData.idx] || null;
            if (!row) {
                throw Error('Invalid node index');
            }

            row.inm_status = nodeData.status || 'success';

            if (nodeData.thumbnail) {
                row.inm_imgdataurl = nodeData.thumbnail;
            }

            if (nodeData.filename) {
                row.inm_filename = nodeData.filename;
            }

            if (nodeData.blob && nodeData.filename) {
                this.addFile(nodeData);
            }

            this.events.emit('data:node:updated', nodeData)
        } catch (error) {
            this.events.emit('app:log:add', Utils.createLogEntry("error", error.message, error));
        }
    }


    /**
     * The full-size image behind a row, if this session still has it:
     * the original file (folder) or the downloaded file in the ZIP (CSV).
     *
     * @param {Object} row
     * @returns {Promise<Blob|null>}
     */
    async fullSizeImage(row) {
        if (row.fileobject instanceof Blob) return row.fileobject;
        if (this.zip && row.inm_filename) {
            const entry = this.zip.file('images/' + row.inm_filename);
            if (entry) return entry.async('blob');
        }
        return null;
    }

    getZip() {
        if (!this.zip) {
            this.zip = new JSZip();
        }
        return this.zip;
    }

    /**
     * Add new file to archive
     *
     * @param {Object} nodeData Object with properties filename and blob
     * @returns {Promise<void>}
     */
    async addFile(nodeData) {
        try {

            const zip = this.getZip();
            if (nodeData.filename && nodeData.blob) {
                const imgFolder = zip.folder("images");
                imgFolder.file(nodeData.filename, nodeData.blob);
            }

        } catch (error) {
            this.events.emit('app:log:add', Utils.createLogEntry("error", error.message, error));
        }
    }
}

class CsvDataSource extends BaseDataSource {

    /**
     * Loads and parses CSV file
     *
     * @param {File} file The CSV file to parse
     * @returns {Promise<Object>} Promise resolving to and object with headers and rows
     */
    async load(file) {
        const results = await Utils.parseTable(file, {header: true, skipEmptyLines: 'greedy'});
        this.clear();
        this.data = results.data;
        this.headers = [...this.headers, ...results.meta.fields];

        return {
            headers: this.headers,
            rows: this.data
        };
    }
}

/**
 * Handles rows whose URL column holds several URLs (e.g. RedNote's "image_urls",
 * "url1,url2,url3", one cell per post).
 *
 * mode "first": keep only the first URL of each post (one image per post).
 * mode "all":   one row per image; other columns are copied.
 * Both add inm_image_index (position in the post) and inm_image_count (images in the post);
 * "first" also keeps the post's full list in inm_all_image_urls.
 *
 * @param {String} column
 * @param {String} mode "first" or "all"
 * @returns {Object} {posts, images}: number of rows with several URLs and image rows created
 */
BaseDataSource.prototype.splitMultiUrlRows = function (column, mode = 'first') {
    // Always start from the rows as loaded, so the choice can be changed and fetched again
    const source = (this.unsplitData && this.unsplitColumn === column) ? this.unsplitData : this.data;
    if (!source.some(row => Utils.splitUrls(row[column]).length > 1)) {
        return {posts: 0, images: 0};
    }
    this.unsplitData = source;
    this.unsplitColumn = column;

    let posts = 0;
    let images = 0;
    const rows = [];
    for (const row of source) {
        const urls = Utils.splitUrls(row[column]);
        if (urls.length > 1) posts++;
        if (!urls.length) {
            rows.push({...row, inm_image_index: '', inm_image_count: 0});
            continue;
        }
        if (mode === 'all') {
            urls.forEach((url, i) => {
                rows.push({...row, [column]: url, inm_image_index: i + 1, inm_image_count: urls.length});
                images++;
            });
        } else {
            // First image only; the full list stays in inm_all_image_urls
            rows.push({...row, [column]: urls[0], inm_image_index: 1, inm_image_count: urls.length,
                inm_all_image_urls: urls.join(',')});
            images++;
        }
    }
    this.data = rows;
    const added = mode === 'all'
        ? ['inm_image_index', 'inm_image_count']
        : ['inm_image_index', 'inm_image_count', 'inm_all_image_urls'];
    this.headers = this.headers.filter(h => h !== 'inm_all_image_urls');
    for (const header of added) {
        if (!this.headers.includes(header)) this.headers.push(header);
    }
    return {posts, images};
};

class FolderDataSource extends BaseDataSource {

    /**
     * YouTube thumbnails downloaded earlier (e.g. "9M2KD6tSkHQ_hq3.jpg") still have
     * their black bars or dark sides: they are trimmed when the image is used.
     */
    async fullSizeImage(row) {
        const blob = await super.fullSizeImage(row);
        if (!blob || !Utils.isYoutubeFilename(row.inm_filename)) return blob;
        try {
            return (await Utils.readShortsThumbnail(blob)).blob;
        } catch (error) {
            return blob;
        }
    }


    /**
     * Loads uploaded file names and objects
     *
     * @param {File[]} files
     * @returns {Promise<Object>}
     */
    async load(files) {
        return new Promise((resolve, reject) => {

            this.clear();

            this.data = Array.from(files)
                .filter(file => file.type.startsWith('image/'))
                .map(file => ({
                    inm_filename: file.name,
                    fileobject: file
                }));


            resolve({
                headers: this.headers,
                rows: this.data
            });
        });
    }
}

/**
 * The columns of all rows together. The first row alone is not enough: if its image
 * could not be downloaded, it lacks the columns that ImgNetMaker adds.
 */
function allColumns(rows) {
    const names = new Set();
    rows.forEach(row => Object.keys(row).forEach(name => names.add(name)));
    return [...names];
}

class BaseDataTarget {
    constructor(name, eventBus) {
        this.name = name;
        this.events = eventBus;
    }

    download(dataSource) {

    }
}

class DataTargetZip extends BaseDataTarget {

    /**
     * Generates ZIP file with images and updated CSV and sends it for downloading
     *
     */
    async download(dataSource) {
        try {
            const zip = dataSource.getZip();

            // Add CSV to ZIP
            // Every column of the uploaded table is kept, in its order; ours are added at the end.
            // As bytes: JSZip can break an emoji when it encodes long text itself.
            const csv = Papa.unparse(dataSource.data, {columns: allColumns(dataSource.data)});
            zip.file("images.csv", new TextEncoder().encode(csv));

            // Generate and send ZIP
            const content = await zip.generateAsync({type: "blob"});
            saveAs(content, "imgnetmaker.zip");

        } catch (error) {
            const logEntry = Utils.createLogEntry(
                'error',
                'Could not generate download file',
                {
                    originalMessage: error.message,
                    errorType: error.name
                });
            this.events.emit('app:log:add', logEntry);
        }
    }
}

class DataTargetCsv extends BaseDataTarget {


    /**
     * Generates CSV file and sends it for downloading
     *
     */
    async download(dataSource) {
        try {
            let csv = Papa.unparse(dataSource.data, {columns: dataSource.headers});
            csv = new Blob([csv], {type: "text/csv;charset=utf-8"});
            saveAs(csv, "imgnetmaker.csv");
        } catch (error) {
            const logEntry = Utils.createLogEntry(
                'error',
                'Could not generate download file', {
                    originalMessage: error.message,
                    errorType: error.name
                });
            this.events.emit('app:log:add', logEntry);
        }
    }
}

/**
 * Handles data management and file operations
 */
class DataModule {
    constructor(events) {
        this.events = events;

        this.dataSources = {};
        this.dataTargets = {};

        this.initEvents();
    }

    getDataSource(sourceName = 'csv') {
        if (this.dataSources[sourceName]) {
            return this.dataSources[sourceName];
        }

        if (sourceName === 'csv') {
            this.dataSources[sourceName] = new CsvDataSource(sourceName, this.events);
        } else if (sourceName === 'folder')  {
            this.dataSources[sourceName] = new FolderDataSource(sourceName, this.events);
        } else {
            throw Error('Unsupported data source');
        }

        return this.dataSources[sourceName];
    }

    clearDataSources() {
        this.dataSources = {};
    }

    getDataTarget(targetName = 'csv') {
        if (this.dataTargets[targetName]) {
            return this.dataTargets[targetName];
        }

        if (targetName === 'csv') {
            this.dataTargets[targetName] = new DataTargetCsv(targetName, this.events);
        } else if (targetName === 'zip') {
            this.dataTargets[targetName] = new DataTargetZip(targetName, this.events);
        } else {
            throw Error('Unsupported target');
        }

        return this.dataTargets[targetName];
    }

    clearDataTargets() {
        this.dataTargets = {};
    }

    initEvents() {
        this.events.on('data:batch:start', (data) => this.onBatchStart(data));
        this.events.on('data:batch:finish', (data) => this.onBatchFinish(data));

        this.events.on('data:node:update', (data) => this.updateNode(data));
        this.events.on('data:node:error', (data) => this.addError(data));
    }

    /**
     * Resets all data
     */
    reset() {
        this.clearDataTargets();
        this.clearDataSources();
    }

    /**
     * Initialize batch (not used by now)
     */
    onBatchStart(data) {

    }

    /**
     * Finish batch
     */
    onBatchFinish(data) {
        this.events.emit('app:batch:ready', data);
    }

    /**
     * Update node in source and target
     *
     * @param {Object} data An Object with the properties idx, row, seed, raw, status, source, target
     */
    async updateNode(data) {
        data.source.update(data);
    }

    /**
     * Handle errors
     *
     * @param {Object} data Object with properties idx, row, url, status, error, source
     */
    addError(data) {
        if (!data.error) {
            return;
        }

        // Add error to table
        const dataSource = data.source;
        if ((data.idx >= 0) && (data.idx < dataSource.data.length)) {
            dataSource.data[data.idx].inm_status = `${data.error.name} ${data.error.statusCode} ${data.error.statusText}`;
        }

        // Log error
        const msg = `${data.error.name}: ${data.error.message}`;
        const details = data.error;
        details.row = data.idx + 1;
        this.events.emit('app:log:add', Utils.createLogEntry("error", msg, details));
    }

    /**
     * Gets processing statistics
     *
     * @returns {Object} Statistics about processed data
     */
    getStats(dataSource) {
        const total = dataSource.data.length;
        const successful = dataSource.data.filter(row => row.inm_status === "success").length;
        const failed = dataSource.data.filter(row => row.inm_status && row.inm_status !== "success" && row.inm_status !== "").length;
        const pending = total - successful - failed;

        return {
            total,
            successful,
            failed,
            pending,
            progress: total > 0 ? (successful + failed) / total : 0
        };
    }
}