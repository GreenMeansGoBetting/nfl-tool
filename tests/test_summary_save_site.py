"""Save image on the Summary cards (common.js summaryCardPng), in a real browser.

2026-12-23: a saved Props Summary came out with every body word in a wide
fallback font spilling out of its box (titles fine), while the card on screen
was right. The browser can call the card's picture ready before its embedded
fonts have loaded, and html-to-image's toPng drew at that moment; the capture
now redraws until two draws match (settledPng).

Found the same day: saving from a phone drew the card small in the corner of a
blank picture, because lifting the phone zoom resized the card's box and its
ResizeObserver shrank the card again mid-capture.

The test browser has no internet, so html-to-image is stood in for."""
import unittest

from helpers import nhl_data  # first: puts tools/ on the import path  # noqa: F401

from site_browser import SiteBrowser

SITE = None

# toSvg hands back a plain picture; drawImage paints the "late font" red on its
# first two draws, then the real picture (green), like a font arriving late.
STAND_INS = """() => {
  const svg = (w, h) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#00ff00"/></svg>`);
  window.zoomsSeen = [];
  window.htmlToImage = { toSvg: async (card) => {
    await new Promise((r) => setTimeout(r, 300));  // room for the ResizeObserver to fire
    window.zoomsSeen.push(card.style.zoom);
    return svg(card.offsetWidth, card.offsetHeight);
  } };
  window.drawsSeen = 0;
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    window.drawsSeen += 1;
    if (window.drawsSeen <= 2) { this.fillStyle = '#ff0000'; return this.fillRect(0, 0, this.canvas.width, this.canvas.height); }
    return draw.apply(this, args);
  };
}"""

CAPTURE = """async () => {
  const url = await summaryCardPng();
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
  const at = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
  return { w: img.width, h: img.height, middle: at(img.width >> 1, img.height >> 1), corner: at(img.width - 2, img.height - 2) };
}"""


def setUpModule():
    global SITE
    SITE = SiteBrowser()


def tearDownModule():
    if SITE:
        SITE.close()


class SummarySaveImage(unittest.TestCase):
    def test_waits_for_the_fonts_to_settle(self):
        page = SITE.open("player-props.html#summary")
        try:
            page.wait_for_selector("#summary-card .sc-inner", state="attached", timeout=20000)
            page.evaluate(STAND_INS)
            shot = page.evaluate(CAPTURE)
            self.assertEqual((shot["w"], shot["h"]), (1160 * 2, 980 * 2))
            self.assertEqual(shot["middle"], [0, 255, 0], "drew before the picture settled")
        finally:
            page.close()

    def test_phone_save_is_the_whole_card(self):
        page = SITE.open("player-props.html#summary")
        try:
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_selector("#summary-card .sc-inner", state="attached", timeout=20000)
            page.wait_for_function("() => document.getElementById('summary-card').style.zoom !== ''")
            phone_zoom = page.evaluate("document.getElementById('summary-card').style.zoom")
            page.evaluate(STAND_INS)
            shot = page.evaluate(CAPTURE)
            self.assertEqual(page.evaluate("window.zoomsSeen"), [""], "the phone zoom came back mid-capture")
            self.assertEqual(shot["corner"], [0, 255, 0])
            self.assertEqual(page.evaluate("document.getElementById('summary-card').style.zoom"), phone_zoom)
        finally:
            page.set_viewport_size({"width": 1440, "height": 1000})
            page.close()

    def test_no_page_errors(self):
        self.assertEqual(SITE.errors, [])


if __name__ == "__main__":
    unittest.main()
