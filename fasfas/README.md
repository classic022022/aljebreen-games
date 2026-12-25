# فصفص

**الرابط الحي:** https://fasfas-qr5v.onrender.com (الإدارة: /admin.html)

لعبة أسئلة وتحديات جماعية بالعربية للعائلة والأصدقاء: لوحة فئات، ست وسائل مساعدة، 17 نوع تحدٍّ، جلسات، لعب سريع، وبطولات. على جهاز واحد (حتى بدون إنترنت) أو من عدة أجهزة برمز غرفة.

| ملف | يشرح |
|---|---|
| [docs/play.md](docs/play.md) | طريقة اللعب والتشغيل على التلفزيون |
| [docs/content.md](docs/content.md) | إدارة الأسئلة والفئات والقواعد |
| [docs/deploy.md](docs/deploy.md) | النشر والتحديث والنسخ الاحتياطي |
| [docs/architecture.md](docs/architecture.md) | البنية والقرارات وقاعدة البيانات |
| [docs/tests.md](docs/tests.md) | نتائج الاختبارات ومعايير القبول |
| [docs/database.md](docs/database.md) | الجداول والعلاقات |
| [docs/changes-v2.md](docs/changes-v2.md) | تغييرات الإصدار 2 وأسبابها |
| [docs/open-issues.md](docs/open-issues.md) | ما لم يُحل ولماذا |
| [docs/features.md](docs/features.md) | المنفذ والمؤجل |
| [docs/brand.md](docs/brand.md) | الاسم والهوية |

## تشغيل محلي
يحتاج Node.js 20.11 أو أحدث.
```bash
npm install
npm start          # http://localhost:3000
npm test           # اختبارات المحرك والخادم
npm run bank       # يعيد بناء content/bank.json من content/
```

## قواعد يجب المحافظة عليها عند التطوير
- كل منطق اللعب في `public/shared/engine.js` فقط، والواجهة ترسل إجراءات ولا تحسب نقاطًا. أي قاعدة جديدة يلزمها اختبار في `test/engine.test.js`.
- في الأونلاين الخادم هو المرجع. لا تُرسل الإجابة لجهاز لا يحق له رؤيتها (`viewFor`).
- لا يُعتمد سؤال بلا مصدر وتاريخ تحقق (`public/shared/validate.js`).
- لا يُستخدم محتوى أي لعبة أخرى، ولا أغانٍ محمية أو صور مشاهير دون حق.
- لا تُحفظ أسماء اللاعبين الأفراد في القاعدة خارج الغرفة المفتوحة.
- تغيير الجداول بترقية جديدة في `server/migrations.js` فقط، ثم `npm run schema` لتحديث الملف الموثّق.
- معرّفات الأسئلة ثابتة (الفئة + الترتيب في الملف)، فأضف الأسئلة الجديدة في آخر ملفات `content/`.
