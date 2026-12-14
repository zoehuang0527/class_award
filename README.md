# 班級獎勵系統

繁體中文教師介面。總覽依座號顯示學生與目前點數，可搜尋姓名或座號、勾選一位或多位學生，再輸入原因與每人要加扣的整數點數。新增學生從 0 點開始，總覽也可顯示負點數。名單可編輯、移出、復原及透過 CSV 批次匯入。

正式版由 `class_accounts` 提供 Google 登入、管理員驗證及家長與學生的權限。 [開啟班級獎勵系統](https://class-accounts-zoe-20261206.web.app/?platform=award)

管理員可從權限中心進入獎勵工具。首次開啟會帶入已登錄姓名的共用名冊；日後可從「匯入名單」帶入共用名冊的新學生。獎勵名單的編輯和移出只處理獎勵工具內的資料。家長與學生只能看到管理員已發布、且對應自己綁定學生的獎勵資料。

正式發布時，在 `class_accounts/scripts/platforms.json` 更新獎勵工具的 Git 提交 ID，再依權限中心部署流程發布。舊網址的轉址也由權限中心的發布指令管理。

## 班級寵物

點選學生卡片的「更換」，可從小狐狸、貓頭鷹及小飛龍中挑選。外觀取決於目前點數：9 點以下為寶寶、10–19 點為幼年、20–29 點為成熟、30 點以上為守護者。這是預設門檻，可在「寵物成長設定」調整，也能選擇扣點時是否退階。停用退階時，外觀依保留的調整紀錄推算有效歷史最高點數，更換種類會保留點數。尚未選擇的學生預設顯示小狐狸。

<details>
<summary>寵物圖稿生成提示詞</summary>

使用內建 ImageGen 生成透明圖稿，再排成網頁使用的 [寵物圖檔](public/pets.png)。

> Create one production sprite atlas for a classroom rewards web app, a single wide 4:3 illustration with transparent background and an exact invisible grid of four equal columns and three equal rows. Each of the twelve square cells must contain one entire isolated compact animal sticker centered horizontally and vertically in its own cell, with generous transparent gutters on all sides, maximum 72 percent of the cell width and height. Never split, skip, merge or shift cells. Each row is the same individual animal evolving left to right across four distinct age stages: column 1 is an adorable very tiny round baby with oversized head and tucked feet, column 2 is a playful juvenile with bigger ears or limbs, column 3 is a proud mature adult with long well-developed limbs or wings and a strong distinct silhouette, column 4 is a majestic magical guardian adult with a dramatically developed silhouette and a small close-fitting glowing accent or crown. Row 1 in order is four ages of a warm orange red fox with cream chest and bushy white-tipped tail. Row 2 in order is four ages of a lavender feathered owl with golden eyes and creamy chest, the final owl has broad symmetrical wings. Row 3 in order is four ages of a mint and jade green dragon with smooth horns, bound wings in youth and powerful open wings in adulthood, friendly. Polished stylized storybook game icons in warm gouache with clean readable contours, saturated friendly colors, minimal detail at small scale. Full-body 3/4 or frontal view, friendly expressions, child-safe and appealing. No extra objects, no scenery, no text, no typography, no frames or gridlines, no cell backgrounds. Render all 12 sprites with real alpha outside each individual sticker.

</details>

## 名單和點數紀錄

在「學生名單」可以直接編輯姓名、座號，或從「已移出學生」復原學生及其點數。活躍名單的座號不可重複。復原時如果原座號已被使用，可指定其他座號。

匯入檔案使用 UTF-8 CSV，第一列為 `座號,姓名`，也接受 `seat,name`。系統會預覽所有資料列並標出重複或錯誤的座號。修正後重新選擇檔案即可匯入，原有名單會保留。

「點數紀錄」每頁顯示 20 筆，可按台灣日期篩選，並將符合篩選的所有紀錄匯出 CSV，每位學生一列。撤銷會為原批次所有學生（含已移出者）記入一筆反向調整，保留原始紀錄。每筆原始調整只能撤銷一次。

## 本機試用

在專案目錄執行：

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

打開 [http://127.0.0.1:4173](http://127.0.0.1:4173)。示範有 30 位虛構學生，異動僅存於此瀏覽器。正式班級會從空白名單開始。

## 獨立 Firebase 測試環境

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

### 點數紀錄與既有資料

每次加扣點只新增一筆包含完整名單的不可改寫紀錄。顯示的點數由舊版唯讀餘額加上新紀錄計算，避免獨立寫入餘額和紀錄。Firestore 規則驗證教師身分、名單及撤銷內容。交易重試會重用紀錄 ID。限制為每次最多 100 人，每人加扣 1 至 999 點。

新版第一次登入時會自動讀取舊版名單並建立新版名單格式。既有點數、寵物、封存學生和歷史紀錄皆可沿用。更新後若仍開著舊版分頁，請重新整理再操作。此版本沿用 Firebase Hosting、Auth 和 Firestore，可使用 Spark 方案。登入時會讀取班級完整紀錄以計算點數和歷史最高點數，資料量越大，初次登入的讀取量也會增加。

## 本機 Firebase 模擬器

```sh
firebase emulators:start --project demo-class-award
```

到 [Emulator UI](http://127.0.0.1:4000) 建立 Email/Password 帳號和對應的 `teachers/<uid>` 文件，再開啟 [模擬器模式](http://127.0.0.1:5000/?emulator=1) 登入。此模式連線到本機 Auth 和 Firestore，Firebase 瀏覽器 SDK 從 Google CDN 載入。

### 驗證

需要 Node.js 22 以上版本。以下指令在本機模擬器測試，使用虛構學生及帳號：

```sh
firebase emulators:exec --project demo-class-award --only auth,firestore 'node --test tests/*.test.mjs'
```
