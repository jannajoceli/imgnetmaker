# ImgNetMaker

ImgNetMaker turns image collections into image networks. It downloads images, turns them into data URLs and builds a network file that opens in [Gephi Lite](https://gephi.org/gephi-lite/) with the images already on the nodes (or a GEXF for Gephi desktop).

Everything runs in your browser; nothing is uploaded.

**Live tool:** https://jannajoceli.github.io/imgnetmaker/

## Three ways in

1. **Image URLs** (CSV with image links → images + data URLs). Downloads each image at full size, gives it a clean filename and a Base64 data URL, and returns a ZIP with the images and the enriched CSV (`inm_status`, `inm_filename`, `inm_imgdataurl`).
2. **Image folder** (folder of images → data URLs). Reads images already on your computer; nothing is downloaded and your folder stays as it is. Optionally add a metadata CSV, matched to the image filenames.
3. **Network only** (CSV or JSON → network file). For data that already holds the images, such as an earlier ImgNetMaker run: one row per image, with a column holding the image (data URL or web link) and metadata columns.

All three end in **network building**: choose the columns that connect the images (e.g. hashtags, accounts), as images ↔ values (bipartite) or images linked by shared values, and download the network file.

Sample data for each path is in [`network-building-data-sample/`](network-building-data-sample/).

## Opening the network in Gephi Lite

1. Go to https://gephi.org/gephi-lite/ and choose **Open a local file** (dragging the file onto the window does not work).
2. The images are already shown on the nodes. To switch them off or on: **Appearance → Nodes → Images**, column `inm_imgdataurl`.
3. Lay out the network, e.g. **Layout → ForceAtlas2 → Guess settings → Start**.

For Gephi desktop, download the GEXF instead and use the Image Preview plugin: in Preview, tick *Render Nodes As Images* and set *Image Path* to your images folder.

## Notes on image downloads

Some image hosts (e.g. Pinterest's `i.pinimg.com`) block downloads from other websites (CORS). For those, ImgNetMaker fetches the image through the open-source image proxy [wsrv.nl](https://wsrv.nl/), so only the image URL is sent there. To use your own proxy, change `RequestModule.PROXY_TEMPLATE` in `docs/src/js/model.js`.

RedNote (Xiaohongshu) image links from Zeeschuimer are signed and expire; ImgNetMaker fetches the same image from `ci.xiaohongshu.com` as a JPEG, 1080 px wide (`RequestModule.REDNOTE_WIDTH`). When cells hold several image URLs (e.g. RedNote carousels), choose *First image per post* (default; the full list is kept in `inm_all_image_urls`) or *All images (carousel)*, one row per image. Columns `inm_image_index` and `inm_image_count` give each image's position.

## Local development

ImgNetMaker is plain HTML, CSS and JavaScript in the [`docs/`](docs/) folder, deployed with GitHub Pages. No build step and no server.

1. Clone the repository.
2. Open `docs/index.html` in your browser.
3. The tool itself is `docs/src/index.html`; its code is in `docs/src/js/`.

## Versions

- **v0.2.0-beta (2026)**: the current version, rebuilt with network building. See [Releases](https://github.com/jannajoceli/imgnetmaker/releases).
- **v0.1.0-beta (2025)**: the first version, including the image-analysis scripts and notebooks used during the project. Its code remains available in the repository history at commit [`513f395`](https://github.com/jannajoceli/imgnetmaker/tree/513f39531c87b2dcb824c32db061131a0ba697b7).

## Credits

ImgNetMaker is conceived and led by Janna Joceli Omena (concept, method and interface design). Contributors are acknowledged under the version they worked on.

### Version 2 · v0.2.0-beta (2026)

Rebuilt by Janna Joceli Omena through method-driven vibe coding with Claude (Anthropic), adding network building for Gephi Lite and broader image download support. Builds on the Version 1 code base.

### Version 1 · v0.1.0-beta (2025)

ImgNetMaker (Imaginative Maker) grew out of an [invited research fellowship](https://www.uni-muenster.de/Kowi/en/mitteilungen/dr-janna-joceli-omena-neue-fellow-am-ifk.shtml) in September 2025. The Net Image Research Initiative was implemented during the Methods Café Week in Münster, Germany, and the tool was produced under the fellowship's umbrella. Janna Joceli Omena developed the conceptual framework and the implementation method, while Jakob Jünger led the software development.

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

## License

MIT License. See [LICENSE](LICENSE).
