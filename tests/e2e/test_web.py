"""Browser test of the built web app against the running API (see the e2e job in CI)."""
import sys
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
    expect(page.get_by_text("1.500 m")).to_be_visible()
    page.keyboard.press("Delete")
    count(2)
    page.keyboard.press("Control+z")
    count(3)
    button(page, "ذخیره").click()
    expect(page.get_by_test_id("save-state")).to_contain_text("نسخه 2 — بدون تغییر")
    page.screenshot(path=screenshot, type="jpeg", quality=60)
    page.reload()
    open_editor(page)
    count(3)
    expect(page.get_by_text("120.00 m²")).to_be_visible()
    button(page, "بستن پروژه").click()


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
