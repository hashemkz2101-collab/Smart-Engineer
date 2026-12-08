"""Browser test of the built web app against the running API (see the e2e job in CI)."""
import re
import sys
import tempfile
import uuid

from playwright.sync_api import expect, sync_playwright

WEB = "http://127.0.0.1:3000"


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def open_editor(page):
    button(page, "باز کردن").click()
    expect(page.get_by_test_id("canvas")).to_be_visible()


def type_points(page, *values):
    field = page.get_by_label("ورود مختصات")
    for value in values:
        field.fill(value)
        field.press("Enter")


def screen_mapping(page):
    """World metres to page pixels, read from the coordinate display (snapping must be off)."""
    box = page.get_by_test_id("canvas").bounding_box()
    readout = page.locator(".editor footer span[dir=ltr]").first

    def probe(dx, dy):
        page.mouse.move(box["x"] + dx, box["y"] + dy)
        page.wait_for_timeout(200)
        words = readout.inner_text().split()
        return box["x"] + dx, box["y"] + dy, float(words[1]), float(words[3])

    px1, py1, x1, y1 = probe(100, 100)
    px2, _, x2, _ = probe(500, 400)
    k = (px2 - px1) / (x2 - x1)
    return lambda x, y: (px1 + (x - x1) * k, py1 - (y - y1) * k)


def cad_tools(page, screenshot: str) -> None:
    count = lambda n: expect(page.get_by_text(f"اجزا: {n} —")).to_be_visible()  # noqa: E731
    dynamic = page.get_by_test_id("dynamic")

    def enter(*values):
        """Types into the box next to the cursor, Tab between fields."""
        for i, value in enumerate(values):
            if i:
                page.keyboard.press("Tab")
            page.keyboard.type(value)
        page.keyboard.press("Enter")

    page.get_by_label("چسبیدن به اجزا").uncheck()
    page.get_by_label("شبکه", exact=True).uncheck()
    box = page.get_by_test_id("canvas").bounding_box()
    middle = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    # exact line lengths and angles typed next to the cursor
    button(page, "خط").click()
    page.mouse.move(*middle)
    expect(dynamic).to_be_visible()
    enter("20", "0")
    expect(dynamic.get_by_label("طول")).to_be_visible()
    enter("4", "0")
    enter("3", "90")
    count(5)
    page.keyboard.press("Escape")
    for first, second in (("20,5", "26,5"), ("23,4", "23,6")):
        button(page, "خط").click()
        type_points(page, first, second)
    count(7)
    button(page, "کمان سه‌نقطه").click()
    type_points(page, "28,8", "29,9", "30,8")
    count(8)
    button(page, "منحنی").click()
    type_points(page, "20,8", "22,9", "24,8")
    button(page, "اتمام").click()
    count(9)
    button(page, "نمایش کل").click()
    button(page, "کوچک‌نمایی").click()
    at = screen_mapping(page)
    # rectangle from typed width and height; the cursor gives the direction
    button(page, "مستطیل").click()
    page.mouse.move(*at(29.5, 4.5))
    enter("27", "3")
    enter("2", "1")
    count(10)
    button(page, "انتخاب").click()
    page.mouse.click(*at(28, 3))
    expect(page.get_by_text("2.00 m²", exact=True)).to_be_visible()
    button(page, "برش").click()
    page.mouse.click(*at(25, 5))
    count(10)
    button(page, "انتخاب").click()
    page.mouse.click(*at(21, 5))
    expect(page.get_by_text("3.000 m", exact=True)).to_be_visible()
    button(page, "آفست").click()
    page.mouse.move(*at(21, 5))
    enter("1")
    page.mouse.click(*at(21, 5))
    page.mouse.click(*at(21, 6))
    count(11)
    button(page, "گرد کردن گوشه").click()
    page.mouse.move(*at(21, 0))
    enter("1")
    page.mouse.click(*at(21, 0))
    page.mouse.click(*at(24, 2))
    count(12)
    button(page, "انتخاب").click()
    page.mouse.click(*at(23.707, 0.293))
    expect(page.get_by_text("1.571 m")).to_be_visible()
    # rotate and scale the offset line by typed values
    page.mouse.click(*at(21.5, 6))
    button(page, "چرخش").click()
    page.mouse.click(*at(20, 6))
    page.mouse.move(*at(22, 7))
    enter("90")
    button(page, "مقیاس").click()
    page.mouse.click(*at(20, 6))
    page.mouse.move(*at(22, 7))
    enter("2")
    button(page, "انتخاب").click()
    page.mouse.click(*at(20, 10.5))
    expect(page.get_by_text("6.000 m", exact=True)).to_be_visible()
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("نسخه 3 — بدون تغییر")
    # picture of the box and the preview while drawing
    button(page, "خط").click()
    page.mouse.click(*at(14, 4))
    page.mouse.move(*at(18, 7))
    page.keyboard.type("4.5")
    page.keyboard.press("Tab")
    page.keyboard.type("35")
    expect(dynamic.get_by_label("زاویه")).to_have_value("35")
    page.screenshot(path=screenshot, type="jpeg", quality=60)


def draw_and_save(page, screenshot: str) -> None:
    page.set_viewport_size({"width": 1280, "height": 800})
    open_editor(page)
    count = lambda n: expect(page.get_by_text(f"اجزا: {n} —")).to_be_visible()  # noqa: E731
    button(page, "زمین").click()
    type_points(page, "0,0", "12,0", "12,10", "@-12,0")
    button(page, "اتمام").click()
    expect(page.get_by_text("120.00 m²")).to_be_visible()
    button(page, "نمایش کل").click()
    button(page, "مستطیل").click()
    type_points(page, "۱،۱", "@6,4")  # Persian digits are accepted
    count(1)
    button(page, "دایره").click()
    type_points(page, "9,7", "1.5")
    count(2)
    button(page, "خط").click()
    box = page.get_by_test_id("canvas").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.35, box["y"] + box["height"] * 0.25)
    page.mouse.click(box["x"] + box["width"] * 0.65, box["y"] + box["height"] * 0.3)
    count(3)
    button(page, "واگرد").click()
    count(2)
    button(page, "ازنو").click()
    count(3)
    # select the circle by clicking where it is drawn, then delete and restore it
    button(page, "انتخاب").click()
    circle = page.locator('[data-testid="canvas"] circle').first
    c = circle.bounding_box()
    page.mouse.click(c["x"] + c["width"], c["y"] + c["height"] / 2)
    radius = page.get_by_test_id("edit-radius")
    expect(radius).to_have_value("1.500")
    radius.fill("2")  # the radius can be edited after drawing
    radius.press("Enter")
    expect(radius).to_have_value("2.000")
    button(page, "واگرد").click()
    expect(page.get_by_test_id("edit-radius")).to_have_value("1.500")
    page.keyboard.press("Delete")
    count(2)
    page.keyboard.press("Control+z")
    count(3)
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("نسخه 2 — بدون تغییر")
    page.reload()
    open_editor(page)
    count(3)
    expect(page.get_by_text("120.00 m²")).to_be_visible()
    cad_tools(page, screenshot)
    page.reload()  # arcs and curves survive the round trip through the server
    open_editor(page)
    count(12)
    dxf_round_trip(page, tempfile.mkdtemp())
    text_and_dimension(page)
    axes_grid(page)
    window_and_grips(page)
    autosave_draft(page)
    levels(page)
    level_view(page)
    walls(page)
    openings(page)
    print_pdf(page)
    button(page, "بستن پروژه").click()


def edit_after_drawing(page, box) -> None:
    """Double click a text to edit it, then change the dimension offset and a circle radius."""
    canvas_text = page.locator('[data-testid="canvas"] text', has_text="اتاق نشیمن")
    spot = canvas_text.bounding_box()
    page.mouse.dblclick(spot["x"] + spot["width"] / 2, spot["y"] + spot["height"] / 2)
    field = page.get_by_test_id("edit-text")
    expect(field).to_be_focused()
    field.fill("آشپزخانه")
    field.press("Enter")
    expect(page.locator('[data-testid="canvas"] text', has_text="آشپزخانه")).to_have_count(1)
    page.get_by_test_id("edit-height").fill("0.4")
    page.get_by_test_id("edit-height").press("Enter")
    page.get_by_test_id("edit-rotation").fill("450")
    page.get_by_test_id("edit-rotation").press("Enter")
    expect(page.get_by_test_id("edit-rotation")).to_have_value("90")  # normalised
    page.get_by_test_id("edit-height").fill("abc")
    page.get_by_test_id("edit-height").press("Enter")
    expect(page.get_by_text("عدد نامعتبر است.")).to_be_visible()
    expect(page.get_by_test_id("edit-height")).to_have_value("0.400")  # the bad value was not applied
    # Escape inside a field gives the old value back and does not leave the tool
    page.get_by_test_id("edit-height").fill("9")
    page.get_by_test_id("edit-height").press("Escape")
    expect(page.get_by_test_id("edit-height")).to_have_value("0.400")
    # undo restores the text before the edits
    for _ in range(2):
        button(page, "واگرد").click()
    expect(page.get_by_test_id("edit-rotation")).to_have_value("0")
    button(page, "ازنو").click()
    button(page, "ازنو").click()
    expect(page.get_by_test_id("edit-rotation")).to_have_value("90")
    # the dimension: click its value text, move its line to the other side
    dim = page.locator('[data-testid="canvas"] text', has_text="4.000").bounding_box()
    page.mouse.click(dim["x"] + dim["width"] / 2, dim["y"] + dim["height"] / 2)
    offset = page.get_by_test_id("edit-offset")
    expect(offset).to_have_value("1.000")
    offset.fill("-1.5")
    offset.press("Enter")
    expect(offset).to_have_value("-1.500")


def text_and_dimension(page) -> None:
    """Both tools: refusals first, then a text and a dimension that survive save and reload."""
    count = lambda n: expect(page.get_by_text(f"اجزا: {n} —")).to_be_visible()  # noqa: E731
    box = page.get_by_test_id("canvas").bounding_box()
    page.get_by_label("چسبیدن به اجزا").uncheck()
    button(page, "متن").click()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    dynamic = page.get_by_test_id("dynamic")
    type_points(page, "2,2")  # no text typed yet
    expect(page.get_by_text("متن را در کادر بنویسید.")).to_be_visible()
    count(12)
    dynamic.get_by_label("متن", exact=True).fill("اتاق نشیمن")
    type_points(page, "2,2")
    count(13)
    expect(page.locator('[data-testid="canvas"] text', has_text="اتاق نشیمن")).to_have_count(1)
    button(page, "اندازه‌گذاری").click()
    type_points(page, "0,0", "4,0", "2,1")
    count(14)
    expect(page.locator('[data-testid="canvas"] text', has_text="4.000")).to_have_count(1)
    button(page, "انتخاب").click()
    edit_after_drawing(page, box)
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    page.reload()
    open_editor(page)
    count(14)
    expect(page.locator('[data-testid="canvas"] text', has_text="اتاق نشیمن")).to_have_count(0)
    expect(page.locator('[data-testid="canvas"] text', has_text="آشپزخانه")).to_have_count(1)
    expect(page.locator('[data-testid="canvas"] text', has_text="4.000")).to_have_count(1)


def window_and_grips(page) -> None:
    """Box selection (window and crossing), then a grip dragged to a new place, undone, and saved."""
    page.get_by_label("چسبیدن به اجزا").uncheck()
    page.get_by_label("شبکه", exact=True).uncheck()
    button(page, "خط").click()
    type_points(page, "40,40", "@2,0")
    button(page, "انتخاب").click()
    button(page, "نمایش کل").click()
    at = screen_mapping(page)
    grips = page.get_by_test_id("grip")

    def drag(a, b):
        page.mouse.move(*at(*a))
        page.mouse.down()
        page.mouse.move(*at(*b), steps=6)
        expect(page.get_by_test_id("select-box")).to_have_count(1)
        page.mouse.up()
        expect(page.get_by_test_id("select-box")).to_have_count(0)

    drag((39, 41), (43, 39))  # left to right, the whole line is inside: window
    expect(grips).to_have_count(2)
    expect(page.get_by_text("2.000 m", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    expect(grips).to_have_count(0)
    drag((41, 41), (43, 39))  # window over half of the line selects nothing
    expect(grips).to_have_count(0)
    drag((41, 41), (41.5, 39))  # right to left would be crossing; this box is narrow and crosses the line
    expect(grips).to_have_count(0)  # ... but it was drawn left to right, so it is a window
    drag((41.5, 41), (41, 39))
    expect(grips).to_have_count(2)  # crossing selects the line it cuts
    end = grips.nth(1).bounding_box()
    page.mouse.move(end["x"] + end["width"] / 2, end["y"] + end["height"] / 2)
    page.mouse.down()
    page.mouse.move(*at(41.5, 39), steps=6)
    page.mouse.move(*at(41, 38), steps=4)
    page.mouse.up()
    expect(page.get_by_text("2.236 m", exact=True)).to_be_visible()  # (40,40) to (41,38)
    button(page, "واگرد").click()
    expect(page.get_by_text("2.000 m", exact=True)).to_be_visible()
    button(page, "ازنو").click()
    expect(page.get_by_text("2.236 m", exact=True)).to_be_visible()
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")


def autosave_draft(page) -> None:
    """Unsaved work is kept on the server: restore it after a reload, then discard another one."""
    objects = lambda: int(re.search(r"اجزا: (\d+)", page.get_by_text(re.compile(r"اجزا: \d+ —")).inner_text())[1])  # noqa: E731
    saved_draft = lambda: expect(page.get_by_test_id("draft-state")).to_have_text("پیش‌نویس ذخیره شد", timeout=15000)  # noqa: E731
    banner = page.get_by_test_id("draft-banner")
    before = objects()
    button(page, "دایره").click()
    type_points(page, "50,50", "1")
    saved_draft()
    page.reload()  # the circle was never saved as a version
    open_editor(page)
    expect(banner).to_be_visible()
    expect(page.get_by_text(f"اجزا: {before} —")).to_be_visible()  # offered, not applied
    button(page, "بازیابی پیش‌نویس").click()
    expect(banner).to_have_count(0)
    expect(page.get_by_text(f"اجزا: {before + 1} —")).to_be_visible()
    expect(page.get_by_test_id("save-state")).to_contain_text("ذخیره‌نشده")
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    page.reload()
    open_editor(page)
    expect(banner).to_have_count(0)  # saving removed the draft
    button(page, "دایره").click()
    type_points(page, "60,60", "1")
    saved_draft()
    page.reload()
    open_editor(page)
    button(page, "دور انداختن").click()
    expect(banner).to_have_count(0)
    expect(page.get_by_text(f"اجزا: {before + 1} —")).to_be_visible()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    page.reload()
    open_editor(page)
    expect(page.get_by_text(f"اجزا: {before + 1} —")).to_be_visible()
    expect(banner).to_have_count(0)  # discarding removed it from the server


def openings(page) -> None:
    """Doors and windows: placed with a click on a wall, cut the wall, edited in the panel, hidden and kept."""
    page.get_by_label("چسبیدن به اجزا").uncheck()
    page.get_by_label("شبکه", exact=True).uncheck()
    button(page, "نمایش کل").click()
    at = screen_mapping(page)
    symbols = page.get_by_test_id("opening")
    rows = page.get_by_test_id("opening-row")
    expect(symbols).to_have_count(0)
    # a click beside the drawing is not on a wall
    button(page, "در").click()
    page.mouse.click(*at(20, 20))
    expect(page.get_by_role("status")).to_have_text("روی یک دیوار کلیک کنید.")
    # the first wall runs from (30,30) to (34,30): a door in the middle, a window before it
    page.mouse.click(*at(32, 30.05))
    expect(symbols).to_have_count(1)
    expect(rows).to_have_count(1)
    expect(page.get_by_label("فاصله از ابتدای دیوار در (متر)")).to_have_value("1.550")
    page.mouse.click(*at(32, 30.05))
    expect(page.get_by_text("هم‌پوشانی")).to_be_visible()
    expect(symbols).to_have_count(1)
    button(page, "پنجره").click()
    page.mouse.click(*at(30.9, 29.95))
    expect(symbols).to_have_count(2)
    expect(page.get_by_label("ارتفاع کف پنجره (متر)")).to_have_value("0.900")
    expect(page.get_by_test_id("wall-edges")).to_have_count(1)
    # a click on the canvas selects the door or the window; Delete removes it, undo brings it back
    button(page, "انتخاب").click()
    chosen = page.locator(".opening.selected")
    expect(chosen).to_have_count(0)
    page.mouse.click(*at(32, 30.05))
    expect(chosen).to_have_count(1)
    expect(chosen).to_have_class(re.compile(r"\bdoor\b"))
    expect(page.locator("li.selected[data-testid=opening-row]")).to_have_count(1)
    # the handle in its middle drags it along the wall; a preview shows it meanwhile; undo puts it back
    expect(page.get_by_test_id("opening-grip")).to_have_count(1)
    offset = page.get_by_label("فاصله از ابتدای دیوار در (متر)")
    page.mouse.move(*at(32, 30))
    page.mouse.down()
    page.mouse.move(*at(32.6, 30), steps=6)
    expect(page.locator(".opening.preview")).to_have_count(1)
    page.mouse.up()
    expect(page.locator(".opening.preview")).to_have_count(0)
    expect(offset).to_have_value("2.150")
    button(page, "واگرد").click()
    expect(offset).to_have_value("1.550")
    # it stops at its neighbour: the window ends at 31.5, so the door cannot go closer than that
    page.mouse.move(*at(32, 30))
    page.mouse.down()
    page.mouse.move(*at(30, 30), steps=6)
    page.mouse.up()
    expect(offset).to_have_value("1.500")
    button(page, "واگرد").click()
    expect(offset).to_have_value("1.550")
    page.mouse.click(*at(30.9, 29.95))
    expect(chosen).to_have_count(1)
    expect(chosen).to_have_class(re.compile(r"\bwindow\b"))
    page.keyboard.press("Delete")
    expect(symbols).to_have_count(1)
    button(page, "واگرد").click()
    expect(symbols).to_have_count(2)
    # several at a time: Shift adds and removes one, a box takes the ones it holds, one Delete removes all
    page.keyboard.press("Escape")
    page.mouse.click(*at(32, 30.05))
    expect(chosen).to_have_count(1)
    page.keyboard.down("Shift")
    page.mouse.click(*at(30.9, 29.95))
    page.keyboard.up("Shift")
    expect(chosen).to_have_count(2)
    expect(page.locator("li.selected[data-testid=opening-row]")).to_have_count(2)
    expect(page.get_by_test_id("opening-grip")).to_have_count(0)  # the handle is for one opening
    page.keyboard.down("Shift")
    page.mouse.click(*at(30.9, 29.95))
    page.keyboard.up("Shift")
    expect(chosen).to_have_count(1)
    page.keyboard.press("Escape")
    expect(chosen).to_have_count(0)
    page.mouse.move(*at(30.2, 30.5))
    page.mouse.down()
    page.mouse.move(*at(32.6, 29.5), steps=6)
    page.mouse.up()
    expect(chosen).to_have_count(2)
    expect(page.get_by_text("2 بازشو انتخاب شده است.")).to_be_visible()
    page.keyboard.press("Delete")
    expect(symbols).to_have_count(0)
    button(page, "واگرد").click()  # one undo brings both back
    expect(symbols).to_have_count(2)
    page.mouse.click(*at(32, 30.05))
    expect(chosen).to_have_count(1)
    # edit in the panel: a door wider than the wall is refused, the swing and the hinge can be changed
    width = page.get_by_label("عرض در (متر)")
    width.fill("5")
    width.press("Tab")
    expect(page.get_by_text("نمی‌گنجد")).to_be_visible()
    expect(width).to_have_value("0.900")
    page.get_by_label("سمت بازشدن در 1").select_option("right")
    page.get_by_label("لولای در 1").select_option("end")
    expect(page.get_by_label("سمت بازشدن در 1")).to_have_value("right")
    # the opening goes with its level and with its wall
    page.get_by_label("نمایش طبقه: اول").uncheck()
    expect(symbols).to_have_count(0)
    expect(rows).to_have_count(0)
    page.get_by_label("نمایش طبقه: اول").check()
    expect(symbols).to_have_count(2)
    button(page, "حذف در").click()
    expect(symbols).to_have_count(1)
    button(page, "واگرد").click()
    expect(symbols).to_have_count(2)
    button(page, "حذف دیوار").nth(0).click()
    expect(symbols).to_have_count(0)
    button(page, "واگرد").click()
    expect(symbols).to_have_count(2)
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")


def print_pdf(page) -> None:
    """Print dialog: scale and paper decide the sheet; a model that does not fit cannot be printed; real PDF size."""
    button(page, "چاپ / PDF").click()
    dialog = page.get_by_role("dialog", name="چاپ و PDF")
    expect(dialog).to_be_visible()
    page.evaluate("window.__printed = 0; window.print = () => { window.__printed += 1; }; true")  # a bare function result would be called
    page.get_by_label("اندازه کاغذ").select_option("A3")
    page.get_by_label("جهت کاغذ").select_option("l")
    page.get_by_label("مقیاس چاپ").select_option("20")
    expect(dialog.get_by_role("alert")).to_contain_text("جا نمی‌شود")
    expect(button(page, "چاپ / ذخیره PDF")).to_be_disabled()
    page.get_by_label("مقیاس چاپ").select_option("auto")
    expect(dialog.get_by_role("alert")).to_have_count(0)
    expect(button(page, "چاپ / ذخیره PDF")).to_be_enabled()
    page.get_by_label("مقیاس چاپ").select_option("1000")
    expect(page.get_by_test_id("sheet-info")).to_contain_text("1:1000")
    expect(page.get_by_test_id("sheet-preview")).to_have_attribute("data-scale", "1000")
    button(page, "چاپ / ذخیره PDF").click()
    assert page.evaluate("window.__printed") == 1
    # what the printer receives: only the sheet, at the paper size
    page.emulate_media(media="print")
    sheet = page.get_by_test_id("sheet-print")
    box = sheet.bounding_box()
    assert abs(box["width"] - 420 / 25.4 * 96) < 1.5, box
    assert abs(box["height"] - 297 / 25.4 * 96) < 1.5, box
    expect(page.get_by_test_id("canvas")).to_be_hidden()
    pdf = page.pdf(prefer_css_page_size=True, print_background=True)
    boxes = re.findall(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]", pdf)
    assert boxes, "no MediaBox in the PDF"
    assert abs(float(boxes[0][0]) - 420 / 25.4 * 72) < 1.5 and abs(float(boxes[0][1]) - 297 / 25.4 * 72) < 1.5, boxes
    page.emulate_media(media="screen")
    button(page, "بستن").click()
    expect(dialog).to_have_count(0)


def levels(page) -> None:
    """Levels: add, rename, elevation, drawings go on the active level, a level in use cannot be removed."""
    page.get_by_label("چسبیدن به اجزا").uncheck()
    page.get_by_label("شبکه", exact=True).uncheck()
    names = page.get_by_label("نام طبقه")
    expect(names).to_have_count(0)
    button(page, "طبقه جدید").click()
    button(page, "طبقه جدید").click()
    expect(names).to_have_count(2)
    expect(names.nth(0)).to_have_value("طبقه 1")
    expect(names.nth(1)).to_have_value("طبقه 2")
    elevations = page.get_by_label("تراز طبقه (متر)")
    expect(elevations.nth(0)).to_have_value("0.000")
    expect(elevations.nth(1)).to_have_value("3.000")  # the next one is placed 3 m above the highest
    names.nth(1).fill("اول")
    names.nth(1).press("Tab")
    elevations.nth(1).fill("3.2")
    elevations.nth(1).press("Tab")
    expect(elevations.nth(1)).to_have_value("3.200")
    names.nth(0).fill("اول")  # a duplicate name is refused and the field gets the old name back
    names.nth(0).press("Tab")
    expect(page.get_by_text("نام طبقه تکراری است.")).to_be_visible()
    expect(names.nth(0)).to_have_value("طبقه 1")
    elevations.nth(0).fill("abc")
    elevations.nth(0).press("Tab")
    expect(page.get_by_text("عدد نامعتبر است.")).to_be_visible()
    expect(elevations.nth(0)).to_have_value("0.000")
    # a new line is put on the active level
    page.get_by_label("طبقه فعال: اول").check()
    button(page, "خط").click()
    type_points(page, "80,80", "@2,0")
    button(page, "انتخاب").click()
    button(page, "نمایش کل").click()
    at = screen_mapping(page)
    page.mouse.move(*at(79, 81))
    page.mouse.down()
    page.mouse.move(*at(83, 79), steps=6)
    page.mouse.up()
    chosen = page.get_by_label("طبقه جزء")
    expect(chosen.locator("option:checked")).to_have_text("اول")
    button(page, "حذف طبقه").nth(1).click()  # level "اول" is in use
    expect(page.get_by_text("طبقه خالی نیست؛ ابتدا اجزای آن را به طبقه دیگر ببرید.")).to_be_visible()
    expect(names).to_have_count(2)
    chosen.select_option(label="بدون طبقه")
    expect(chosen.locator("option:checked")).to_have_text("بدون طبقه")
    chosen.select_option(label="اول")  # and back, then save: the assignment must survive a reload
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    page.reload()
    open_editor(page)
    expect(names).to_have_count(2)
    expect(names.nth(1)).to_have_value("اول")
    expect(elevations.nth(1)).to_have_value("3.200")
    page.get_by_label("چسبیدن به اجزا").uncheck()  # a reload resets the options; the mapping needs exact coordinates
    page.get_by_label("شبکه", exact=True).uncheck()
    button(page, "انتخاب").click()
    button(page, "نمایش کل").click()
    at = screen_mapping(page)
    page.mouse.move(*at(79, 81))
    page.mouse.down()
    page.mouse.move(*at(83, 79), steps=6)
    page.mouse.up()
    expect(page.get_by_label("طبقه جزء").locator("option:checked")).to_have_text("اول")
    page.get_by_label("طبقه جزء").select_option(label="بدون طبقه")
    button(page, "حذف طبقه").nth(1).click()  # now empty
    expect(names).to_have_count(1)
    button(page, "واگرد").click()  # undo brings the level back
    expect(names).to_have_count(2)
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")


def level_view(page) -> None:
    """A level can be hidden and locked, and the view is saved; hidden drawings are not counted or picked."""
    total = lambda: int(re.search(r"اجزا: (\d+) —", page.get_by_text(re.compile(r"اجزا: \d+ —")).inner_text()).group(1))  # noqa: E731
    page.get_by_label("طبقه فعال: اول").check()
    button(page, "خط").click()
    type_points(page, "100,100", "@2,0")
    base = total()
    shown = page.get_by_label("نمایش طبقه: اول")
    shown.uncheck()
    expect(page.get_by_text(f"اجزا: {base - 1} —")).to_be_visible()
    button(page, "خط").click()
    type_points(page, "110,110")
    expect(page.get_by_text("طبقه فعال پنهان است.")).to_be_visible()
    shown.check()
    expect(page.get_by_text(f"اجزا: {base} —")).to_be_visible()
    # lock: the drawing can be selected but not deleted or changed
    page.get_by_label("قفل طبقه: اول").check()
    button(page, "انتخاب").click()
    button(page, "نمایش کل").click()
    at = screen_mapping(page)
    page.mouse.move(*at(99, 101))
    page.mouse.down()
    page.mouse.move(*at(103, 99), steps=6)
    page.mouse.up()
    page.keyboard.press("Delete")
    expect(page.get_by_text("طبقه این جزء قفل است.")).to_be_visible()
    assert total() == base
    page.get_by_label("قفل طبقه: اول").uncheck()
    button(page, "پاک‌کردن").click()  # the focus is on the checkbox, so the Delete key would not reach the editor
    expect(page.get_by_text(f"اجزا: {base - 1} —")).to_be_visible()
    button(page, "واگرد").click()
    expect(page.get_by_text(f"اجزا: {base} —")).to_be_visible()
    # a DXF file can be imported into a level: its drawings are hidden with that level
    button(page, "ذخیره").click()  # the import works on the saved version, which must have the level
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    bare = f"{tempfile.mkdtemp()}/level.dxf"
    open(bare, "w", encoding="utf-8").write("0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n100\n21\n0\n0\nENDSEC\n0\nEOF\n")
    button(page, "ورود DXF").click()
    dialog = page.get_by_role("dialog", name="ورود DXF")
    dialog.get_by_label("فایل DXF").set_input_files(bare)
    dialog.get_by_label("واحد فایل").select_option("cm")
    dialog.get_by_label("طبقهٔ مقصد").select_option(label="اول")
    dialog.get_by_role("button", name="بررسی فایل").click()
    dialog.get_by_role("button", name="افزودن به پروژه").click()
    expect(page.get_by_text(f"اجزا: {base + 1} —")).to_be_visible()
    shown.uncheck()
    expect(page.get_by_text(f"اجزا: {base - 1} —")).to_be_visible()
    button(page, "واگرد").click()
    expect(page.get_by_text(f"اجزا: {base + 1} —")).to_be_visible()
    button(page, "واگرد").click()
    expect(page.get_by_text(f"اجزا: {base} —")).to_be_visible()
    # the view is saved with the project and comes back after a reload
    locked = page.get_by_label("قفل طبقه: اول")
    locked.check()
    shown.uncheck()
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    page.reload()
    open_editor(page)
    expect(page.get_by_label("قفل طبقه: اول")).to_be_checked()
    expect(page.get_by_label("نمایش طبقه: اول")).not_to_be_checked()
    expect(page.get_by_text(f"اجزا: {base - 1} —")).to_be_visible()
    # and changed back
    page.get_by_label("نمایش طبقه: اول").check()
    page.get_by_label("قفل طبقه: اول").uncheck()
    expect(page.get_by_text(f"اجزا: {base} —")).to_be_visible()
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")


def walls(page) -> None:
    """Walls: drawn on the active level, chained, edited in the panel, hidden with their level, kept by the server."""
    page.get_by_label("طبقه فعال: اول").check()
    walls_on_canvas = page.get_by_test_id("wall")
    expect(walls_on_canvas).to_have_count(0)
    button(page, "دیوار").click()
    canvas = page.get_by_test_id("canvas").bounding_box()
    page.mouse.move(canvas["x"] + canvas["width"] / 2, canvas["y"] + canvas["height"] / 2)
    page.get_by_test_id("dynamic").get_by_label("ضخامت دیوار", exact=True).fill("0.25")
    type_points(page, "30,30", "@4,0", "@0,3")  # two chained walls
    button(page, "انتخاب").click()
    expect(walls_on_canvas).to_have_count(2)
    expect(page.get_by_test_id("wall-edges")).to_have_count(1)  # one outline for all walls of the level
    thickness = page.get_by_label("ضخامت دیوار (متر)")
    expect(thickness).to_have_count(2)
    expect(thickness.nth(0)).to_have_value("0.250")
    thickness.nth(0).fill("0.3")
    thickness.nth(0).press("Tab")
    expect(thickness.nth(0)).to_have_value("0.300")
    thickness.nth(1).fill("abc")
    thickness.nth(1).press("Tab")
    expect(page.get_by_text("عدد نامعتبر است.")).to_be_visible()
    button(page, "حذف دیوار").nth(1).click()
    expect(walls_on_canvas).to_have_count(1)
    button(page, "واگرد").click()
    expect(walls_on_canvas).to_have_count(2)
    page.get_by_label("نمایش طبقه: اول").uncheck()
    expect(walls_on_canvas).to_have_count(0)
    page.get_by_label("نمایش طبقه: اول").check()
    expect(walls_on_canvas).to_have_count(2)
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    page.reload()
    open_editor(page)
    expect(walls_on_canvas).to_have_count(2)
    expect(page.get_by_label("ضخامت دیوار (متر)").nth(0)).to_have_value("0.300")
    # a wall is selected by clicking it on the canvas or in the list; Delete removes it
    page.get_by_label("چسبیدن به اجزا").uncheck()  # a reload resets the options; the mapping needs exact coordinates
    page.get_by_label("شبکه", exact=True).uncheck()
    button(page, "انتخاب").click()
    button(page, "نمایش کل").click()
    at = screen_mapping(page)
    selected = page.locator(".wall.selected")
    expect(selected).to_have_count(0)
    page.mouse.click(*at(32, 30))
    expect(selected).to_have_count(1)
    expect(page.locator('.walls li[data-selected="true"]')).to_have_count(1)
    page.keyboard.press("Delete")
    expect(walls_on_canvas).to_have_count(1)
    button(page, "واگرد").click()
    expect(walls_on_canvas).to_have_count(2)
    page.mouse.click(*at(20, 20))  # empty ground clears the selection
    expect(selected).to_have_count(0)
    page.get_by_role("button", name="انتخاب دیوار 2").click()
    expect(selected).to_have_count(1)
    page.mouse.click(*at(20, 20))
    # no level, no wall
    button(page, "دیوار").click()
    page.get_by_label("طبقه فعال: بدون طبقه").check()
    type_points(page, "50,50")  # the first point is already refused
    expect(page.get_by_text("برای کشیدن دیوار ابتدا یک طبقه بسازید و فعال کنید.")).to_be_visible()
    expect(walls_on_canvas).to_have_count(2)
    button(page, "انتخاب").click()


def axes_grid(page) -> None:
    """Axes: automatic names by direction, a typed name, refused renames, undo, save, DXF and reload."""
    count = lambda n: expect(page.get_by_text(f"اجزا: {n} —")).to_be_visible()  # noqa: E731
    names = lambda: page.get_by_test_id("axis-label")  # noqa: E731
    box = page.get_by_test_id("canvas").bounding_box()
    button(page, "محور").click()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    for a, b in (("0,0", "12,0"), ("0,0", "0,10"), ("6,0", "6,10")):  # horizontal: letter, vertical: number
        type_points(page, a, b)
    expect(page.get_by_test_id("axis")).to_have_count(3)
    assert [names().nth(i).input_value() for i in range(3)] == ["A", "1", "2"]
    count(14)  # axes are not drawings
    # a typed name is used once
    page.get_by_test_id("dynamic").get_by_label("نام محور").fill("X")
    type_points(page, "12,0", "12,10")
    assert [names().nth(i).input_value() for i in range(4)] == ["A", "1", "2", "X"]
    type_points(page, "9,0", "9,10")
    assert names().nth(4).input_value() == "3"
    button(page, "انتخاب").click()
    # renames: a duplicate (also with other case) is refused and the old name stays
    names().nth(2).fill("a")
    names().nth(2).press("Enter")
    expect(page.get_by_text("نام محور تکراری است.")).to_be_visible()
    expect(names().nth(2)).to_have_value("2")
    names().nth(2).fill("B2")
    names().nth(2).press("Enter")
    expect(names().nth(2)).to_have_value("B2")
    # delete one and bring it back with undo
    page.get_by_role("button", name="حذف محور X").click()
    expect(page.get_by_test_id("axis")).to_have_count(4)
    button(page, "واگرد").click()
    expect(page.get_by_test_id("axis")).to_have_count(5)
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("بدون تغییر")
    with page.expect_download() as info:
        button(page, "خروجی DXF").click()
    path = f"{tempfile.mkdtemp()}/axes.dxf"
    info.value.save_as(path)
    assert "SE-AXES" in open(path, encoding="utf-8").read()
    page.reload()
    open_editor(page)
    expect(page.get_by_test_id("axis")).to_have_count(5)
    assert [names().nth(i).input_value() for i in range(5)] == ["A", "1", "B2", "X", "3"]
    count(14)


def dxf_round_trip(page, tmp_dir: str) -> None:
    """Export the saved version, then import the same file back: units come from the file."""
    with page.expect_download() as info:
        button(page, "خروجی DXF").click()
    path = f"{tmp_dir}/export.dxf"
    info.value.save_as(path)
    text = open(path, encoding="utf-8").read()
    assert "AC1" in text and "EOF" in text
    button(page, "ورود DXF").click()
    dialog = page.get_by_role("dialog", name="ورود DXF")
    dialog.get_by_label("فایل DXF").set_input_files(path)
    dialog.get_by_role("button", name="بررسی فایل").click()
    expect(dialog.get_by_label("گزارش ورود")).to_contain_text("از فایل")
    dialog.get_by_role("button", name="افزودن به پروژه").click()
    expect(dialog).to_have_count(0)
    state = page.get_by_test_id("save-state")
    expect(state).to_contain_text("ذخیره‌نشده")
    button(page, "واگرد").click()  # one undo removes the whole import
    expect(state).to_contain_text("بدون تغییر")
    # the file must be checked before anything unsaved is lost: export needs a saved state
    # a file without units is refused until the user names the unit
    bare = f"{tmp_dir}/bare.dxf"
    open(bare, "w", encoding="utf-8").write("0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n100\n21\n0\n0\nENDSEC\n0\nEOF\n")
    button(page, "ورود DXF").click()
    dialog = page.get_by_role("dialog", name="ورود DXF")
    dialog.get_by_label("فایل DXF").set_input_files(bare)
    dialog.get_by_role("button", name="بررسی فایل").click()
    expect(dialog.get_by_role("alert")).to_contain_text("واحد")
    dialog.get_by_label("واحد فایل").select_option("cm")
    dialog.get_by_role("button", name="بررسی فایل").click()
    expect(dialog.get_by_label("گزارش ورود")).to_contain_text("انتخاب شما")
    dialog.get_by_role("button", name="انصراف").click()
    expect(state).to_contain_text("بدون تغییر")


def main(screenshot: str) -> None:
    email = f"e2e-{uuid.uuid4().hex[:8]}@example.com"
    password = "correct-horse-battery"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 800, "height": 800})
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(WEB)
        page.get_by_role("button", name="ساخت حساب").click()
        page.get_by_label("نام").fill("کاربر آزمایشی")
        page.get_by_label("ایمیل").fill(email)
        page.get_by_label("رمز عبور").fill(password)
        page.get_by_role("button", name="ثبت‌نام").click()
        expect(page.get_by_text("پروژه‌ای نیست.")).to_be_visible()
        page.get_by_label("نام پروژه جدید").fill("خانه نمونه")
        page.get_by_role("button", name="ساخت پروژه").click()
        expect(page.get_by_role("listitem")).to_contain_text("خانه نمونه")
        page.reload()  # the session survives a reload
        expect(page.get_by_role("listitem")).to_contain_text("خانه نمونه")
        page.screenshot(path=screenshot, type="jpeg", quality=60)
        draw_and_save(page, screenshot.replace("projects", "editor"))
        page.get_by_role("button", name="حذف", exact=True).click()
        expect(page.get_by_text("پروژه‌ای نیست.")).to_be_visible()
        page.get_by_role("button", name="نمایش حذف‌شده‌ها").click()
        page.get_by_role("button", name="بازگردانی").click()
        expect(page.get_by_text("پروژه‌ای نیست.")).to_be_visible()
        page.get_by_role("button", name="نمایش پروژه‌های فعال").click()
        expect(page.get_by_role("listitem")).to_contain_text("خانه نمونه")
        page.get_by_role("button", name="خروج").click()
        page.get_by_label("ایمیل").fill(email)
        page.get_by_label("رمز عبور").fill("wrong-password")
        page.get_by_role("button", name="ورود", exact=True).click()
        expect(page.get_by_text("ایمیل یا رمز نادرست است.")).to_be_visible()
        assert errors == [], errors
        browser.close()
    print("e2e passed")


if __name__ == "__main__":
    main(sys.argv[1])
