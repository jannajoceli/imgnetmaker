/**
 * Utility functions for the Image CSV Processor
 * Static functions that don't depend on application state
 */
class Utils {

    /**
     * Remove all CSS classes starting with a prefix
     *
     * @param {HTMLElement} element
     * @param {String} prefix
     */
    static removeClasses(element, prefix) {
         [...element.classList]
            .filter(cls => cls.startsWith(prefix))
            .forEach(cls => element.classList.remove(cls));
    }

    /**
     * Splits a cell holding several URLs ("url1,url2", "url1; url2", "url1 url2")
     * into a list. Splits only where the next part starts with http(s)://,
     * so commas inside a URL are kept.
     *
     * @param {String} value
     * @returns {String[]}
     */
    static splitUrls(value) {
        return String(value || '')
            .split(/[\s,;|]+(?=https?:\/\/)/i)
            .map(v => v.trim().replace(/[,;|]+$/, ''))
            .filter(Boolean);
    }

    /**
     * Parses a table file with Papa Parse, also accepting Excel workbooks.
     * Excel files are detected by their content (not their name), so an
     * .xlsx saved as "something.csv" still works. The first sheet is used.
     * SheetJS is loaded on demand, only when an Excel file is opened.
     *
     * @param {File} file
     * @param {Object} papaOptions Papa Parse options (header, skipEmptyLines, ...)
     * @returns {Promise<Object>} Papa Parse results ({data, meta, errors})
     */
    static async parseTable(file, papaOptions = {}) {
        let source = file;
        if (await Utils.isExcelFile(file)) {
            const XLSX = await Utils.loadSheetJS();
            const workbook = XLSX.read(await file.arrayBuffer(), {type: 'array'});
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            source = XLSX.utils.sheet_to_csv(sheet, {blankrows: false});
        }
        return new Promise((resolve, reject) => {
            Papa.parse(source, {
                ...papaOptions,
                complete: resolve,
                error: reject
            });
        });
    }

    /**
     * True if the file is an Excel workbook: .xlsx (a zip, starts with "PK")
     * or legacy .xls (OLE2, starts with D0 CF 11 E0).
     *
     * @param {File} file
     * @returns {Promise<boolean>}
     */
    static async isExcelFile(file) {
        const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
        const isZip = bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04;
        const isOle = bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0;
        return isZip || isOle;
    }

    /**
     * Loads the SheetJS library once, on first use.
     *
     * @returns {Promise<Object>} The global XLSX object
     */
    static loadSheetJS() {
        if (window.XLSX) return Promise.resolve(window.XLSX);
        if (!Utils._sheetJsPromise) {
            Utils._sheetJsPromise = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
                script.onload = () => resolve(window.XLSX);
                script.onerror = () => {
                    Utils._sheetJsPromise = null;
                    reject(new Error('Could not load the Excel reader. Save the file as CSV and try again.'));
                };
                document.head.appendChild(script);
            });
        }
        return Utils._sheetJsPromise;
    }

    /**
     * Generates a unique filename from a URL, handling duplicates
     *
     * @param {string} url - The image URL
     * @param {number} index - Row index for fallback naming
     * @param {Set} usedFilenames - Set of already used filenames
     * @param {string} defaultExtension The extension to add if the path does not end with a file extension
     * @returns {string} Unique filename
     */
    static generateUniqueFilename(url, index, usedFilenames, defaultExtension = '.jpg') {
        try {
            const urlObj = new URL(url);
            let filename = urlObj.pathname.split("/").pop() || `image_${index}`;

            // YouTube gives every thumbnail the same name (maxresdefault.jpg):
            // put the video ID in front, so an image can be traced to its video
            const video = /^\/(?:vi|vi_webp|an_webp)\/([\w-]{6,})\//.exec(urlObj.pathname);
            if (video && /(^|\.)(ytimg|youtube)\.com$/i.test(urlObj.hostname)) filename = `${video[1]}_${filename}`;
            
            // Remove query parameters if they exist
            filename = filename.split('?')[0];

            // Remove image-style suffixes such as RedNote's "!nc_n_webp_mw_1"
            filename = filename.split('!')[0] || `image_${index}`;
            
            // Add extension if missing
            if (!filename.includes(".") || filename.endsWith(".")) {
                filename = filename.replace(/\.$/, '') + defaultExtension;
            }
            
            // Ensure image filename uniqueness by adding suffix if needed
            let uniqueFilename = filename;
            let suffix = 1;
            while (usedFilenames.has(uniqueFilename)) {
                const lastDotIndex = filename.lastIndexOf('.');
                if (lastDotIndex > 0) {
                    const name = filename.substring(0, lastDotIndex);
                    const ext = filename.substring(lastDotIndex);
                    uniqueFilename = `${name}_${suffix}${ext}`;
                } else {
                    uniqueFilename = `${filename}_${suffix}`;
                }
                suffix++;
            }
            
            return uniqueFilename;
        } catch (e) {
            // If URL parsing fails, use fallback
            let fallback = `image_${index}.jpg`;
            let suffix = 1;
            while (usedFilenames.has(fallback)) {
                fallback = `image_${index}_${suffix}.jpg`;
                suffix++;
            }
            return fallback;
        }
    }

    /**
     * Creates a thumbnail from a blob
     *
     * @param {Blob} blob - The image blob
     * @param {number} maxSize - Maximum thumbnail size in pixels
     * @returns {Promise<string>} Promise resolving to data URL
     */
    /**
     * Resizes an image (Blob or File) for the network file: longest side at most
     * maxSize pixels, never enlarged, white behind transparent areas, JPEG.
     *
     * @param {Blob} blob - The full-size image
     * @param {number} maxSize - Longest side in pixels (64, 128 or 256)
     * @returns {Promise<string>} Promise resolving to a JPEG data URL
     */
    static async resizeForNetwork(blob, maxSize) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            const url = URL.createObjectURL(blob);
            img.onload = () => {
                const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(img.width * scale));
                canvas.height = Math.max(1, Math.round(img.height * scale));
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                URL.revokeObjectURL(url);
                resolve(canvas.toDataURL('image/jpeg', 0.82));
            };
            img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
            img.src = url;
        });
    }

    static isYoutubeThumbnail(url) {
        return /^https?:\/\/(?:i\d*\.ytimg|img\.youtube)\.com\/(?:vi|vi_webp|an_webp)\//i.test(url || '');
    }

    /** The names ImgNetMaker gives to YouTube thumbnails: video ID, then YouTube's own name */
    static isYoutubeFilename(name) {
        return /(?:^|\/)[\w-]{11}_(?:maxres|sd|hq|mq)?(?:default|[0-3])(?:_\d+)?\.(?:jpe?g|webp)$/i.test(name || '');
    }

    /**
     * YouTube places the upright picture of a Short in the middle of a wide thumbnail and
     * fills both sides with the same picture, enlarged to the full width and darkened.
     * This compares the sides with that enlarged picture, so dark or bordered
     * thumbnails of ordinary videos are not mistaken for Shorts.
     *
     * @param {Blob} blob - A YouTube thumbnail
     * @param {boolean} trim - Cut the sides, keeping a thin strip of each as a sign of a Short
     * @returns {Promise<{upright: boolean, score: number, blob: Blob}>}
     */
    static async readShortsThumbnail(blob, trim = true) {
        const img = new Image();
        const objectUrl = URL.createObjectURL(blob);
        try {
            img.src = objectUrl;
            await img.decode();
            const ratio = 9 / 16;
            const result = {upright: false, score: 0, blob};
            if (img.width / img.height < 1.2) return result;

            // Small copy: enough to compare the pictures
            const h = 180, w = Math.round(h * img.width / img.height);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', {willReadFrequently: true});
            ctx.drawImage(img, 0, 0, w, h);
            const px = ctx.getImageData(0, 0, w, h).data;
            const light = (x, y) => {
                const i = (y * w + x) * 4;
                return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
            };
            const middle = h * ratio, zoom = w / middle, left = (w - middle) / 2;

            // Pearson correlation between each side and the enlarged middle
            const compare = (from, to) => {
                let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
                for (let y = 4; y < h - 4; y += 2) {
                    for (let x = from; x < to; x += 2) {
                        const side = light(x, y);
                        const source = light(
                            Math.min(w - 1, Math.max(0, Math.round((x + 0.5 - w / 2) / zoom + w / 2 - 0.5))),
                            Math.min(h - 1, Math.max(0, Math.round((y + 0.5 - h / 2) / zoom + h / 2 - 0.5))));
                        n++; a += side; b += source; aa += side * side; bb += source * source; ab += side * source;
                    }
                }
                const spread = Math.sqrt(Math.max(0, n * aa - a * a) * Math.max(0, n * bb - b * b));
                return {match: spread > 0 ? (n * ab - a * b) / spread : 0, darker: b > 0 ? a / b : 1};
            };
            const one = compare(3, Math.floor(left) - 3);
            const two = compare(Math.ceil(w - left) + 3, w - 3);
            result.score = Math.min(one.match, two.match);
            result.upright = result.score > 0.6 && one.darker < 0.8 && two.darker < 0.8;
            if (!trim) return result;

            // YouTube's 4:3 stills of wide videos (hqdefault, hq1...) have black bars above and below
            if (!result.upright) {
                if (Math.abs(img.width / img.height - 4 / 3) > 0.03) return result;
                const bar = Math.floor(h * 0.125) - 2;
                let sum = 0, bright = 0, count = 0;
                for (let y = 0; y < bar; y++) {
                    for (const row of [y, h - 1 - y]) {
                        for (let x = 0; x < w; x += 2) {
                            const v = light(x, row);
                            sum += v; count++;
                            if (v > 32) bright++;
                        }
                    }
                }
                if (sum / count > 14 || bright / count > 0.01) return result;
                const wide = document.createElement('canvas');
                wide.width = img.width;
                wide.height = Math.round(img.width * 9 / 16);
                wide.getContext('2d').drawImage(img, 0, Math.round((img.height - wide.height) / 2),
                    img.width, wide.height, 0, 0, wide.width, wide.height);
                result.blob = await new Promise((resolve, reject) =>
                    wide.toBlob(b => (b ? resolve(b) : reject(new Error('Could not trim the image'))), 'image/jpeg', 0.92));
                return result;
            }

            const middleWidth = img.height * ratio;
            const width = Math.round(middleWidth * (1 + 2 * Utils.SHORTS_STRIP));
            const out = document.createElement('canvas');
            out.width = width;
            out.height = img.height;
            out.getContext('2d').drawImage(img, Math.round((img.width - width) / 2), 0, width, img.height, 0, 0, width, img.height);
            result.blob = await new Promise((resolve, reject) =>
                out.toBlob(b => (b ? resolve(b) : reject(new Error('Could not trim the image'))), 'image/jpeg', 0.92));
            return result;
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }

    static async createThumbnailFromBlob(blob, maxSize = 50) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const ctx = canvas.getContext("2d");
                let scale = Math.min(maxSize / img.width, maxSize / img.height);
                canvas.width = img.width * scale;
                canvas.height = img.height * scale;
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL("image/jpeg"));
            };
            img.onerror = reject;
            img.src = URL.createObjectURL(blob);
        });
    }

     /**
     * Creates a thumbnail from an image file.
     *
     * @param {File} file - Image file to process
     * @param {number} maxSize - Maximum thumb width and height
     * @returns {Promise<string>} - Promise resolving to base64 data URL of the thumbnail
     */
    static async createThumbnailFromFile(file, maxSize = 50) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = event => {
          const img = new Image();
          img.onload = () => {
            let width = img.width;
            let height = img.height;

            if (width > height) {
              if (width > maxSize) {
                height = Math.round(height * (maxSize / width));
                width = maxSize;
              }
            } else {
              if (height > maxSize) {
                width = Math.round(width * (maxSize / height));
                height = maxSize;
              }
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            const dataURL = canvas.toDataURL('image/png');
            resolve(dataURL);
          };

          img.onerror = error => {console.log(error); reject(error);};
          img.src = event.target.result;
        };

        reader.onerror = error => reject(error);
        try {
            reader.readAsDataURL(file);
        } catch (error) {
            console.log(error);
            reject(error)
        }
      });
    }

    /**
     * Formats timestamp for logging
     * @returns {string} Formatted timestamp
     */
    static getCurrentTimestamp() {
        return new Date().toISOString().substring(11, 19);
    }

    /**
     * Creates a structured error log entry
     * @param {string} severity - 'error', 'warn', 'info'  
     * @param {string} msg - Short error message
     * @param {Object} details - Object containing error details
     * @returns {Object} Structured log entry
     */
    static createLogEntry(severity, msg, details = {}) {
        return {
            timestamp: Utils.getCurrentTimestamp(),
            severity: severity,
            msg: msg,
            details: details
        };
    }

    static capitalize(str) {
      if (!str) return "";
      return str.charAt(0).toUpperCase() + str.slice(1);
    }

    /**
     * Validates if a string is a valid URL
     *
     * @param {string} string - The string to validate
     * @returns {boolean} True if valid URL
     */
    static isValidUrl(string) {
        try {
            new URL(string);
            return true;
        } catch (_) {
            return false;
        }
    }

    static humanizeError(error) {
        if (error.name === "TypeError") {
            return "Network Error";
        } else if (error.message.includes("404")) {
            return "File Not Found (404)";
        } else if (error.message.includes("403")) {
            return "Access Forbidden (403)";
        } else if (error.message.includes("500")) {
            return "Server Error (500)";
        } else {
            return error.message || "Unknown error";
        }
    }
}

// Strip of each dark side kept on a trimmed YouTube Short, as a share of the picture width
Utils.SHORTS_STRIP = 0.08;
