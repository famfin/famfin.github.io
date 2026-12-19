// Menyiapkan proyek Android Capacitor di CI / lokal setelah `npm run build`.
// Tidak membutuhkan folder `android/` tersimpan di git: bisa men-generate ulang secara deterministik dari `capacitor.config.json`.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const p = rel => resolve(root, rel);
const pkg = JSON.parse(readFileSync(p("package.json"), "utf8"));

function run(cmd, args) {
  console.log(`> ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
}

function computeVersionCode(version) {
  const override = process.env.ANDROID_VERSION_CODE?.trim();
  if (override) {
    const n = Number.parseInt(override, 10);
    if (!Number.isInteger(n) || n < 1) throw new Error(`ANDROID_VERSION_CODE tidak valid: ${override}`);
    return n;
  }
  const [maj = 0, min = 0, pat = 0] = String(version)
    .replace(/-.*$/, "")
    .split(".")
    .map(v => Number.parseInt(v, 10) || 0);
  return Math.max(1, maj * 10000 + min * 100 + pat);
}

async function generateAssets() {
  const { default: sharp } = await import("sharp");
  mkdirSync(p("assets"), { recursive: true });

  const iconSvg = readFileSync(p("public/icon.svg"), "utf8");
  // Foreground adaptive icon: hanya elemen putih (rumah + koin) di kanvas transparan, masuk zona aman 66%.
  const foregroundSvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <g transform="translate(512 520) scale(1.25) translate(-256 -256)">
    <path d="M256 88 L444 252 Q452 260 444 268 L420 268 V408 Q420 424 404 424 H108 Q92 424 92 408 V268 H68 Q60 260 68 252 Z" fill="#ffffff"/>
    <circle cx="256" cy="316" r="66" fill="#0f766e"/>
    <circle cx="256" cy="316" r="46" fill="none" stroke="#ffffff" stroke-width="10"/>
    <rect x="249" y="292" width="14" height="48" rx="7" fill="#ffffff"/>
  </g>
</svg>`.trim();

  await sharp({
    create: { width: 1024, height: 1024, channels: 4, background: "#0f766e" }
  }).png().toFile(p("assets/icon-background.png"));

  await sharp(Buffer.from(foregroundSvg)).resize(1024, 1024).png().toFile(p("assets/icon-foreground.png"));
  await sharp(Buffer.from(iconSvg)).resize(1024, 1024).png().toFile(p("assets/icon-only.png"));

  const iconPng = await sharp(Buffer.from(iconSvg)).resize(512, 512).png().toBuffer();
  await sharp({
    create: { width: 2732, height: 2732, channels: 4, background: "#0f766e" }
  })
    .composite([{ input: iconPng, gravity: "center" }])
    .png()
    .toFile(p("assets/splash.png"));

  run("npx", ["capacitor-assets", "generate", "--android"]);
}

function patchBuildGradle(versionCode, versionName) {
  const gradlePath = p("android/app/build.gradle");
  let gradle = readFileSync(gradlePath, "utf8");

  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);

  if (!gradle.includes("ANDROID_KEYSTORE_PATH")) {
    const signingBlock = `    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath != null && !ksPath.isEmpty()) {
                storeFile file(ksPath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {`;
    gradle = gradle.replace(/buildTypes\s*\{/, signingBlock);
    gradle = gradle.replace(
      /(buildTypes\s*\{\s*release\s*\{)/,
      `$1\n            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }`
    );
  }

  writeFileSync(gradlePath, gradle, "utf8");
}

function patchManifest() {
  const manifestPath = p("android/app/src/main/AndroidManifest.xml");
  let xml = readFileSync(manifestPath, "utf8");
  if (/android:allowBackup=/.test(xml)) {
    xml = xml.replace(/android:allowBackup="[^"]*"/, 'android:allowBackup="false"');
  } else {
    xml = xml.replace("<application", '<application android:allowBackup="false"');
  }
  // Pengingat memakai alarm tidak-exact (jam 09.00 boleh bergeser beberapa menit). Plugin local-notifications menambahkan
  // SCHEDULE_EXACT_ALARM lewat manifest-merger; dibuang karena membuka layar "Alarms & reminders" dan dibatasi kebijakan Play Store.
  if (!xml.includes("SCHEDULE_EXACT_ALARM")) {
    if (!xml.includes("xmlns:tools=")) {
      xml = xml.replace("<manifest", '<manifest xmlns:tools="http://schemas.android.com/tools"');
    }
    xml = xml.replace(
      "</manifest>",
      '    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" tools:node="remove" />\n</manifest>'
    );
  }
  writeFileSync(manifestPath, xml, "utf8");
}

/** Ikon status bar notifikasi: Android hanya memakai kanal alpha, jadi harus siluet putih (bukan ikon launcher berwarna). */
function writeNotificationIcon() {
  const dir = p("android/app/src/main/res/drawable");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    resolve(dir, "ic_stat_famfin.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="512"
    android:viewportHeight="512">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M256,88 L444,252 Q452,260 444,268 L420,268 V408 Q420,424 404,424 H108 Q92,424 92,408 V268 H68 Q60,260 68,252 Z" />
</vector>
`,
    "utf8"
  );
}

async function main() {
  const versionName = String(pkg.version);
  const versionCode = computeVersionCode(versionName);
  console.log(`Menyiapkan Android untuk FamFin v${versionName} (versionCode ${versionCode})`);

  if (!existsSync(p("android"))) {
    run("npx", ["cap", "add", "android"]);
  }

  await generateAssets();
  patchBuildGradle(versionCode, versionName);
  patchManifest();
  writeNotificationIcon();
  run("npx", ["cap", "sync", "android"]);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
