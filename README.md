# Delta Software LTD — Website + Admin Panel + Client App

🌐 **সবার ইন্টারনেট** — ফাইবার ইন্টারনেট, অনলাইন বিল পেমেন্ট ও ২৪/৭ সাপোর্ট (Mithapukur, Rangpur)

## এই repo-তে যা আছে

| Path | বিবরণ |
|---|---|
| `/` (root `index.html`) | Landing page — Panel ও Client App-এর প্রবেশদ্বার |
| `/panel/` | Admin/Reseller panel — customer, bill, payment gateway, CRM Auto Machine, RADIUS, রিপোর্ট |
| `/client/` | Customer self-care app — CID login, bill pay, Live TV, Priya support (Demo CID: `520525`) |

যোগাযোগ: WhatsApp/Hotline **01719-394430** · `sminternet.wifi@gmail.com` · Branch Manager: **Mahamudul Hasan**

---

## 🚀 GitHub থেকে Vercel-এ Deploy (step-by-step)

### ধাপ ১ — GitHub repo তৈরি ও কোড upload

**Option A — GitHub Desktop (সবচেয়ে সহজ, নতুনদের জন্য)**
1. [desktop.github.com](https://desktop.github.com) থেকে GitHub Desktop install করে login করুন
2. এই zip টা unzip করুন → `delta-github-vercel` folder পাবেন
3. GitHub Desktop-এ **File → Add local repository** → ওই folder select করুন → **Publish repository** → নাম দিন (যেমন `delta-software-ltd`) → Publish

**Option B — git command দিয়ে**
```bash
cd delta-github-vercel
git init
git add .
git commit -m "Delta Software LTD - Panel + Client App"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/delta-software-ltd.git
git push -u origin main
```
(আগে github.com-এ গিয়ে একই নামে নতুন empty repo তৈরি করে রাখুন।)

### ধাপ ২ — Vercel-এ Import
1. [vercel.com](https://vercel.com) → **Login with GitHub** (GitHub account দিয়েই)
2. **Add New → Project** → **Import Git Repository** → আপনার repo (`delta-software-ltd`) select করুন → **Import**
3. Settings: Framework Preset = **Other**, Root Directory = `./` (default), Build Command = খালি, Output Directory = খালি → **Deploy**
4. ১ মিনিট অপেক্ষা করুন — live URL পেয়ে যাবেন, যেমন:
   - `https://delta-software-ltd.vercel.app/` — landing
   - `https://delta-software-ltd.vercel.app/panel/` — Admin Panel
   - `https://delta-software-ltd.vercel.app/client/` — Client App
   - `https://delta-software-ltd.vercel.app/client/Delta-Client.apk` — Android APK direct download 📱

### এরপর থেকে update
GitHub-এর `main` branch-এ নতুন কোড push করলেই Vercel **auto-deploy** করে দেবে — আলাদা কিছু করতে হবে না।

### নিজের domain (optional)
Vercel Project → **Settings → Domains** → আপনার domain যোগ করে DNS-এ CNAME দিন (`cname.vercel-dns.com`)।

---

## ⚠️ নিরাপত্তা নোট
- এই repo-তে **কোনো password/secret নেই** — panel/client front-end demo data ব্যবহার করে।
- ⚠️ Production signing key (`*.keystore`, `KEYSTORE-INFO.txt`) **GitHub-এ কখনো upload করবেন না** — `.gitignore`-এ block করা আছে। ওগুলো নিরাপদ জায়গায় আলাদা backup রাখুন।
- Real RADIUS API backend (`delta-radius-api`) Vercel static hosting-এ চলে না — ওটা VPS/Docker-এ deploy হয় (আলাদা README দেখুন)।
