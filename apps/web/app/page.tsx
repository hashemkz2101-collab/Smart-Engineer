import { SCHEMA_VERSION, polygonPerimeterMm, polygonTwiceAreaMm2 } from "@smart-engineer/building-model";

// fixed sample, only to prove that the shared package is wired into the application
const SAMPLE = [{ x: 0, y: 0 }, { x: 10_000, y: 0 }, { x: 10_000, y: 20_000 }, { x: 0, y: 20_000 }];

export default function Home() {
  const area = Number(polygonTwiceAreaMm2(SAMPLE)) / 2 / 1_000_000;
  const perimeter = polygonPerimeterMm(SAMPLE) / 1000;
  return (
    <main>
      <h1>Smart Engineer</h1>
      <p>اسکلت اولیه برنامه (فاز ۲). محیط CAD و صفحه ورود هنوز ساخته نشده‌اند.</p>
      <p>
        نمونه ثابت از هسته مشترک (نسخه مدل {SCHEMA_VERSION}): مساحت {area} مترمربع، محیط {perimeter} متر
      </p>
    </main>
  );
}
