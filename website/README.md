# The webpage

The public page about Quill: plain HTML and CSS, with no outside requests. It isn't part of the app or its image.

```sh
WEBSITE_URL=https://quill.example DEMO_URL=https://demo.quill.example npm run build:website
```

puts it in `dist-website/`, which any host of plain files can serve. Leave out `DEMO_URL` and the page has no "Try the
demo" button.

`page.png` is made by `npm run pictures`; the other pictures come from `docs/images/`. The font is
[Familjen Grotesk](https://github.com/Familjen-Sthlm/Familjen-Grotesk), under the [SIL Open Font License](fonts/OFL.txt).
