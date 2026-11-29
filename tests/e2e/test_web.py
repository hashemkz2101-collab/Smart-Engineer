"""Browser test of the built web app against the running API (see the e2e job in CI)."""
import sys
import uuid

from playwright.sync_api import expect, sync_playwright

WEB = "http://127.0.0.1:3000"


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
