# ImgNetMaker

ImgNetMaker turns image collections into image networks. It downloads images, turns them into data URLs and builds a network file that opens in [Gephi Lite](https://gephi.org/gephi-lite/) with the images already on the nodes (or a GEXF for Gephi desktop).

Everything runs in your browser; nothing is uploaded.

**Live tool:** https://jannajoceli.github.io/imgnetmaker/

![ImgNetMaker in use: from a CSV of image URLs to an image network in Gephi Lite, then from a folder to 2,979 images arranged in Collective Image Lab](media/imgnetmaker-demo-2026-12.gif)

*From a CSV of YouTube trending videos (US) to an image network in Gephi Lite: layout, node size by degree, communities and colours. Then from a folder of 2,979 YouTube thumbnails to one JSON file, arranged by similarity in Collective Image Lab (sped up).*

## Three ways in

1. **Image URLs** (CSV with image links → images + data URLs). Downloads each image at full size, gives it a clean filename and a Base64 data URL, and returns a ZIP with the images and the enriched CSV (`inm_status`, `inm_filename`, `inm_imgdataurl`). You can also download one JSON file with small copies of the images.
2. **Image folder** (folder of images → data URLs). Reads images already on your computer; nothing is downloaded and your folder stays as it is. Optionally add a metadata CSV, matched to the image filenames. The JSON file is available here too.
3. **Network only** (CSV or JSON → network file). For data that already holds the images, such as an earlier ImgNetMaker run: one row per image, with a column holding the image (data URL or web link) and metadata columns.

All three end in **network building**: choose the columns that connect the images (e.g. hashtags, accounts), as images ↔ values (bipartite) or images linked by shared values, and download the network file.

Sample data for each path is in [`network-building-data-sample/`](network-building-data-sample/). For a larger test, `sample_4_christmas_youtube_3000_image_links.csv` lists 3,000 images from 795 YouTube videos about Christmas (video IDs and links only).

## Arranging the images visually

After either of the first two paths, **Download JSON file** gives one file with a small copy of every image as a data URL (512, 256 or 128 px), together with every column of the table you uploaded (`metadata`). It opens in [Collective Image Lab](https://jannajoceli.github.io/collective-image-lab/), which arranges up to 3,000 images by similarity, content, hue or metadata, or in any tool that reads data URLs:

```json
{"format": "image-data-urls/1", "image_size": 256, "count": 1, "images": [{"name": "a.jpg", "data": "data:image/jpeg;base64,...", "metadata": {"account": "ana", "date": "2026-12-24"}}]}
```

## Opening the network in Gephi Lite

1. Go to https://gephi.org/gephi-lite/ and choose **Open a local file** (dragging the file onto the window does not work).
2. The images are already shown on the nodes. To switch them off or on: **Appearance → Nodes → Images**, column `inm_imgdataurl`.
3. Lay out the network, e.g. **Layout → ForceAtlas2 → Guess settings → Start**.

For Gephi desktop, download the GEXF instead and use the Image Preview plugin: in Preview, tick *Render Nodes As Images* and set *Image Path* to your images folder.

## Notes on image downloads

Some image hosts (e.g. Pinterest's `i.pinimg.com`) block downloads from other websites (CORS). For those, ImgNetMaker fetches the image through the open-source image proxy [wsrv.nl](https://wsrv.nl/), so only the image URL is sent there. To use your own proxy, change `RequestModule.PROXY_TEMPLATE` in `docs/src/js/model.js`.

RedNote (Xiaohongshu) image links from Zeeschuimer are signed and expire; ImgNetMaker fetches the same image from `ci.xiaohongshu.com` as a JPEG, 1080 px wide (`RequestModule.REDNOTE_WIDTH`). When cells hold several image URLs (e.g. RedNote carousels), choose *First image per post* (default; the full list is kept in `inm_all_image_urls`) or *All images (carousel)*, one row per image. Columns `inm_image_index` and `inm_image_count` give each image's position.

YouTube thumbnails (`i.ytimg.com`): YouTube places the upright picture of a Short in a wide thumbnail and fills the sides with the same picture, enlarged and darkened. ImgNetMaker recognises this pattern and, by default, trims the sides, keeping a thin strip of each (`Utils.SHORTS_STRIP`). It also cuts the black bars above and below YouTube's 4:3 stills; choose *Keep as YouTube gives them* to leave them. YouTube thumbnails you downloaded earlier are trimmed too when you start from a folder, recognised by their filename (video ID and YouTube's own name, e.g. `9M2KD6tSkHQ_hq3.jpg`). Images from other platforms are never trimmed. The column `inm_youtube_shape` says `upright (Shorts)` or `wide or square`, a distinction the YouTube API does not make. It is read from the image: Shorts with plain bars count as `wide or square`. Filenames start with the video ID, and `hqdefault` is used when a video has no `maxresdefault`.

## Local development

ImgNetMaker is plain HTML, CSS and JavaScript in the [`docs/`](docs/) folder, deployed with GitHub Pages. No build step and no server.

1. Clone the repository.
2. Open `docs/index.html` in your browser.
3. The tool itself is `docs/src/index.html`; its code is in `docs/src/js/`.

## Versions

- **v0.2.1-beta (2026)**: the current version. The live tool also has updates from December 2026: the JSON file for arranging up to 3,000 images visually, and trimmed YouTube thumbnails.
- **v0.2.0-beta (2026)**: rebuilt with network building. See [Releases](https://github.com/jannajoceli/imgnetmaker/releases).
- **v0.1.0-beta (2025)**: the first version, including the image-analysis scripts and notebooks used during the project. Its code remains available in the repository history at commit [`513f395`](https://github.com/jannajoceli/imgnetmaker/tree/513f39531c87b2dcb824c32db061131a0ba697b7).

## Credits

ImgNetMaker is conceived and led by Janna Joceli Omena (concept, method and interface design). Contributors are acknowledged under the version they worked on.

### Version 2 · v0.2.0-beta to v0.2.1-beta (2026)

Rebuilt by Janna Joceli Omena through method-driven vibe coding with Claude (Anthropic). Builds on the Version 1 code base. New in this version:

* Network building: images ↔ values (bipartite) or images linked by shared values, as a Gephi Lite file with the images on the nodes or a GEXF for Gephi, also usable on its own from any CSV or JSON.
* Automatic matching of a metadata CSV to the image filenames in folder mode.
* Image downloads from hosts that block other websites (e.g. Pinterest), and from RedNote (Xiaohongshu), including posts with several images.
* Excel files accepted in all table uploads, including .xlsx files saved as .csv.
* A redesigned, minimal welcome page and interface.
* Updates in the live tool, December 2026: a JSON file with small copies of the images and their metadata, for arranging up to 3,000 of them in Collective Image Lab; recognition of YouTube Shorts, and trimming of the dark sides and black bars in YouTube thumbnails.

### Version 1 · v0.1.0-beta (2025)

ImgNetMaker grew out of an [invited research fellowship](https://www.uni-muenster.de/Kowi/en/mitteilungen/dr-janna-joceli-omena-neue-fellow-am-ifk.shtml) in September 2025. The Net Image Research Initiative was implemented during the Methods Café Week in Münster, Germany, and the tool was produced under the fellowship's umbrella. Janna Joceli Omena developed the conceptual framework and the implementation method, while Jakob Jünger led the software development.

Concept, Method & Interface Design: Janna Joceli Omena · Engineering Lead: Jakob Jünger · Development: Katharina Maubach, Lennart Höfig, Jane Knispel

Participants in the Methods Café Week helped shape the project, including:

* Annabell Jendrilek
* [Georg Hertkorn](https://orcid.org/0009-0005-0760-2818)
* Henrieke Kotthoff
* [Jakob Jünger](https://orcid.org/0000-0003-1860-6695)
* Jane Knispel
* [Janna Joceli Omena](https://orcid.org/0000-0001-8445-9502)
* Johanna Stahl
* [Katharina Maubach](https://orcid.org/0009-0005-1466-7943)
* [Lennart Höfig](https://orcid.org/0009-0001-8500-3117)
* [Luana Moraes Costa](https://orcid.org/0009-0004-3303-8408)
* [Maiia Guseva](https://orcid.org/0009-0006-5024-7919)
* [Paula Dicke](https://orcid.org/0009-0001-2141-1031)

## Third-party components and design credits

* Background image by [Pawel Czerwinski](https://unsplash.com/de/@pawel_czerwinski), used under the Unsplash Licence.
* ImgNetMaker logo © 2025 Janna Joceli Omena, licensed under CC BY 4.0. Its iconography draws on B. Gobbo and J. J. Omena's *Researching visual protest and politics with 'extra-hard' data* (2024); the ImgNetMaker mark is a newly redrawn square-node variant.
* [IBM Plex Mono](https://github.com/IBM/plex) and [Inter](https://rsms.me/inter/) fonts (welcome page), via Google Fonts, SIL OFL 1.1.
* [three.js](https://threejs.org/) (opening animation), MIT Licence.
* [Papa Parse](https://www.papaparse.com/), MIT Licence.
* [JSZip](https://stuk.github.io/jszip/), MIT Licence.
* [FileSaver.js](https://github.com/eligrey/FileSaver.js), MIT Licence.
* [SheetJS Community Edition](https://sheetjs.com/) (reading Excel files, loaded only when needed), Apache License 2.0.
* Image proxy [wsrv.nl](https://wsrv.nl/), an open-source service, for hosts that block direct downloads.

## How to cite

If you use ImgNetMaker in your research or teaching, please cite the version you used:

> Omena, J. J., & Jünger, J. (2026). *ImgNetMaker* (Version v0.2.1-beta) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.25212570

This DOI covers all versions and opens the latest one. Each version also has its own DOI, listed on that page (v0.2.1-beta: https://doi.org/10.5281/zenodo.25213924).

GitHub's **Cite this repository** button (from `CITATION.cff`) gives the same reference in other formats.

## License

MIT License. See [LICENSE](LICENSE).
