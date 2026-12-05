# 班級獎勵系統

繁體中文教師介面。總覽依座號顯示學生與目前點數，可搜尋姓名或座號、勾選一位或多位學生，再輸入原因與每人要加扣的整數點數。新增學生從 0 點開始。移出學生後會保留過去的點數調整紀錄。總覽可顯示負點數，點數紀錄頁顯示最近 100 筆調整。

正式網站部署於 Firebase 專案 `class-915`。 [開啟班級獎勵系統](https://class-915.web.app/)

## 班級寵物

點選學生卡片的「更換」，可從小狐狸、貓頭鷹及小飛龍中挑選。外觀取決於目前點數：9 點以下為寶寶、10–19 點為幼年、20–29 點為成熟、30 點以上為守護者。更換種類會保留點數，尚未選擇的學生預設顯示小狐狸。

<details>
<summary>寵物圖稿生成提示詞</summary>

使用內建 ImageGen 生成透明圖稿，再排成網頁使用的 [寵物圖檔](public/pets.png)。

> Create one production sprite atlas for a classroom rewards web app, a single wide 4:3 illustration with transparent background and an exact invisible grid of four equal columns and three equal rows. Each of the twelve square cells must contain one entire isolated compact animal sticker centered horizontally and vertically in its own cell, with generous transparent gutters on all sides, maximum 72 percent of the cell width and height. Never split, skip, merge or shift cells. Each row is the same individual animal evolving left to right across four distinct age stages: column 1 is an adorable very tiny round baby with oversized head and tucked feet, column 2 is a playful juvenile with bigger ears or limbs, column 3 is a proud mature adult with long well-developed limbs or wings and a strong distinct silhouette, column 4 is a majestic magical guardian adult with a dramatically developed silhouette and a small close-fitting glowing accent or crown. Row 1 in order is four ages of a warm orange red fox with cream chest and bushy white-tipped tail. Row 2 in order is four ages of a lavender feathered owl with golden eyes and creamy chest, the final owl has broad symmetrical wings. Row 3 in order is four ages of a mint and jade green dragon with smooth horns, bound wings in youth and powerful open wings in adulthood, friendly. Polished stylized storybook game icons in warm gouache with clean readable contours, saturated friendly colors, minimal detail at small scale. Full-body 3/4 or frontal view, friendly expressions, child-safe and appealing. No extra objects, no scenery, no text, no typography, no frames or gridlines, no cell backgrounds. Render all 12 sprites with real alpha outside each individual sticker.

</details>

## 本機試用

在專案目錄執行：

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

打開 [http://127.0.0.1:4173](http://127.0.0.1:4173)。示範有 30 位虛構學生，異動僅存於此瀏覽器。正式班級會從空白名單開始。

## 設定 Firebase

1. 在 [Firebase Console](https://console.firebase.google.com/) 建立專用專案，註冊一個 Web 應用程式並開啟 Hosting。頁面會從 Hosting 讀取公開的 Web 設定。
2. 在 **Build → Firestore Database** 建立預設的 Cloud Firestore 資料庫，選擇正式模式。
3. 在 **Build → Authentication → Sign-in method** 啟用 Email/Password。到 **Users** 建立教師帳號，並複製該帳號的 UID。
4. 在 Firestore 新增集合 `teachers`，以教師 UID 作為文件 ID，加入布林欄位 `enabled`，值設為 `true`。只有在教師名單上的帳號能讀寫自己班級的資料。
5. 安裝 Firebase CLI 後，在此專案目錄執行以下指令，將 `YOUR_PROJECT_ID` 換成專用 Firebase 專案的 ID。

```sh
firebase login
firebase deploy --only auth,firestore:rules,hosting --project YOUR_PROJECT_ID
```

若已登入且憑證過期，執行 `firebase login --reauth`。部署成功後開啟 CLI 顯示的 Hosting URL，以教師帳號登入。可從「新增學生」建立正式名單。使用既有 Firebase 專案時，部署會更新預設資料庫的 Firestore 規則。

點數調整使用 Firestore 交易，同一次操作的學生點數與紀錄會一起儲存。教師移出學生時保留歷史姓名與座號。限制為每次選取最多 100 人，每人加扣 1 至 999 點。

## 本機 Firebase 模擬器

```sh
firebase emulators:start --project demo-class-award
```

到 [Emulator UI](http://127.0.0.1:4000) 建立 Email/Password 帳號和對應的 `teachers/<uid>` 文件，再開啟 [模擬器模式](http://127.0.0.1:5000/?emulator=1) 登入。此模式連線到本機 Auth 和 Firestore，Firebase 瀏覽器 SDK 從 Google CDN 載入。
