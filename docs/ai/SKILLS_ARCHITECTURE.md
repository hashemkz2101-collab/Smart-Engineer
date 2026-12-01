# معماری سیستم Skillها

وضعیت: نسخه بسته `1.0.0`. این سیستم راهنما و ابزار توسعه است و **قابلیتی به محصول اضافه نمی‌کند**.

گزارش آزمون: [SKILLS_TEST_REPORT.md](SKILLS_TEST_REPORT.md)

## ساختار

```
.claude/skills/<name>/SKILL.md      دستور اصلی (کوتاه)
                      references/   جزئیات؛ فقط هنگام نیاز خوانده می‌شود
                      scripts/      محاسبه و کنترل قطعی (Python استاندارد)
                      assets/       قالب و نمونه پیکربندی
scripts/skills_common.py            فهرست Skillها، نسخه و قواعد مشترک
scripts/validate_skills.py          اعتبارسنجی
scripts/package_skills.py           ساخت ZIP و manifest در dist/skills
scripts/sync_skills.py              مقایسه و نصب در پوشه دیگر
tests/skills/                       آزمون‌ها و سناریوهای فعال‌سازی
```

## ده Skill و مرز مسئولیت

| Skill | مسئول | ابزار |
|---|---|---|
| smart-engineer-core | هماهنگی، وضعیت واقعی، قواعد ایمنی، مسیریابی | `project_snapshot.py` |
| software-architecture | مرز ماژول، وابستگی، طراحی API و داده | قالب ADR |
| backend-engineering | FastAPI، پایگاه داده، احراز هویت، فایل در سرور | — |
| frontend-engineering | Next.js، React، رابط وب و ویندوز | — |
| cad-bim-engineering | هندسه، مدل ساختمان، قالب‌های فایل | — |
| architectural-design | طراحی پلان و کنترل هندسی | `check_rooms.py` |
| quantity-surveying | متره و برآورد قابل ردیابی | `takeoff.py` |
| ai-orchestration | Gateway، ارائه‌دهنده‌ها، مسیریابی مدل | `check_provider_config.py` |
| testing-debugging | آزمون و رفع خطا | `run_checks.py` |
| github-devops | Git، CI، انتشار، سند تحویل | `pre_commit_check.py` |

## تصمیم‌های طراحی

- متن Skillها انگلیسی است (قابل‌حمل و کم‌حجم)؛ پاسخ به مالک فارسی می‌ماند.
- Frontmatter فقط `name` و `description`.
- توضیح هر Skill حداکثر ۲۰۰ نویسه است: راهنمای Claude.ai عدد ۲۰۰ و مشخصه باز عدد ۱۰۲۴ را می‌گوید؛ حد کوچک‌تر هر دو را رعایت می‌کند.
- هر ZIP مستقل است: پیوند بین Skillها وجود ندارد و ارجاع به Skill دیگر فقط با نام است. فایل مخزن با پیشوند `repo:` مشخص می‌شود.
- قاعده Commit در `github-devops` و خلاصه یک‌خطی آن در `core` و `CLAUDE.md` است تا بدون بارشدن Skill هم رعایت شود.
- `package_skills.py` و `validate_skills.py` از اسکن اسرار موجود در `github-devops` استفاده می‌کنند.

## کاهش مصرف Claude

- در شروع فقط نام و توضیح Skillها در زمینه قرار می‌گیرد؛ متن کامل هنگام نیاز بار می‌شود (progressive disclosure).
- هر `SKILL.md` کمتر از ۶۰ خط است و جزئیات در `references` است.
- `core` فقط Skillهای لازم را معرفی می‌کند و سند تحویل مرجع ادامه کار است.
- شمارش، متره، کنترل ابعاد و کنترل‌ها با اسکریپت انجام می‌شود.
- کار به وظایف مستقل تقسیم و نتیجه هرکدام خلاصه می‌شود.

این روش‌ها مصرف را کم می‌کنند ولی **محدودیت مصرف را حذف نمی‌کنند**. مقدار صرفه‌جویی اندازه‌گیری نشده است.

## استفاده برای Qwen، Codex و عامل‌های دیگر

قالب از مشخصه باز [Agent Skills](https://agentskills.io/specification) پیروی می‌کند.

1. عاملی که استاندارد را پشتیبانی می‌کند: پوشه Skillها را با `sync_skills.py --target <مسیر آن عامل>` نصب کنید (مسیر و پشتیبانی هر ابزار را از مستند خودش بررسی کنید).
2. عامل بدون پشتیبانی: فهرست `name` و `description` را در دستور سیستم بگذارید؛ ابزاری بدهید که متن Skill انتخاب‌شده و فایل‌های همان پوشه را بخواند و اسکریپت‌های مجاز را در محیط محدود اجرا کند. این بارگذار **ساخته نشده** و بخشی از کار AI Gateway است.

رفتار هیچ مدلی غیر از آنچه در گزارش آزمون آمده، بررسی نشده است.
