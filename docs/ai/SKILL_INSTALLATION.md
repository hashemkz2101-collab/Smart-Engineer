# نصب Skillها

دستورها در ریشه مخزن اجرا می‌شوند. آزموده روی Python 3.11 تا 3.13 در لینوکس و Python 3.12 روی لینوکس و ویندوز در CI. در ویندوز به‌جای `python3` از `py` یا `python` استفاده کنید. PyYAML اختیاری است.

## آماده‌سازی

```
python3 scripts/validate_skills.py
python3 scripts/package_skills.py          # خروجی: dist/skills/*.zip و manifest.json
```

## Claude Code

**درون همین مخزن:** پوشه `.claude/skills/` وجود دارد؛ پس از دریافت فایل‌ها، `claude` را در ریشه مخزن اجرا کنید. برای فراخوانی دستی: `/smart-engineer-core`.

**برای همه پروژه‌ها (اختیاری):**

```
python3 scripts/sync_skills.py --target ~/.claude/skills            # فقط گزارش
python3 scripts/sync_skills.py --target ~/.claude/skills --apply    # نصب
```

ویندوز: `--target "%USERPROFILE%\.claude\skills"` (در PowerShell: `"$HOME\.claude\skills"`).
Skill متفاوت بازنویسی نمی‌شود؛ پس از بررسی، `--force` نسخه قبلی را به پوشه پشتیبان منتقل می‌کند. فایل‌ها حذف نمی‌شوند.
اگر همان Skill هم شخصی و هم در پروژه نصب باشد، دو نسخه خواهید داشت؛ یکی کافی است.

## Claude.ai

طبق [راهنمای رسمی](https://support.claude.com/en/articles/12512180-use-skills-in-claude) (بررسی 2026-12-01):

1. در `Settings > Capabilities` گزینه اجرای کد (`Code execution and file creation`) روشن باشد.
2. `Customize > Skills` ← دکمه `+` ← `+ Create skill` ← `Upload a skill`.
3. هر ZIP را جدا بارگذاری کنید و روشن نگه دارید.

هر ZIP پوشه‌ای هم‌نام Skill دارد که `SKILL.md` در ریشه همان پوشه است.
در Claude.ai مخزن به‌طور خودکار در دسترس نیست؛ فایل‌های لازم را پیوست کنید.

## به‌روزرسانی

دوباره بسته‌بندی کنید و نسخه قبلی را جایگزین کنید. نسخه در `scripts/skills_common.py` است. ZIPها commit نمی‌شوند (`dist/` در `.gitignore`).
