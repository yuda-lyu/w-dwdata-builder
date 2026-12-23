# w-dwdata-builder 規則帳本(藍圖)

> 本檔為程式碼須長成什麼樣之規則,附判準與對應測試;**現況**(各條做到哪裡)見 `sgud/state/state.md`。
> 套件定位:`WDwdataBuilder`——基於檔案之下載數據與任務建構器(下載、比對、依新增/變更/刪除呼叫使用端函數、搬移結果),本身不列舉資料夾,以使用端傳入之 `funGetCurrent` 取得既有數據。

## 1. wsemi 列舉函數之用法(`fsTreeFolder` 等)

> 需求出處:wsemi 1.9.80 起列舉函數(`fsTreeFolder`、`fsTreeFolderWithHash`、`fsGetFilesInFolder`、`fsGetFilesWithHashInFolder`、`fsGetFoldersInFolder` 及各 `*Core`)之第 2 參數由 `levelLimit`(舊預設 1 層)改為 `opt = {}`;Gitea #220。
> 盤點指令(每處須為 `{ levelLimit: n }` 或表意窮舉之省略,不得為數字):`git grep -nE "\b(fsTreeFolder|fsTreeFolderWithHash|fsGetFilesInFolder|fsGetFilesWithHashInFolder|fsGetFoldersInFolder)(Core)?\s*\(" -- . ':!dist' ':!docs'`

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-WS-01 | 本庫(含 `src` 之 JSDoc 範例、根目錄 `g*.mjs` 範例、README、測試)呼叫上列列舉函數,第 2 參數一律為物件;須維持舊行為「只列第 1 層」者寫 `{ levelLimit: 1 }`,**不得省略第 2 參數**(新版省略即窮舉全部層級),**不得傳數字**(新版拋 `invalid opt: must be an object`) | 盤點指令見本節表上方;站點全集見 `sgud/state/state.md`;`test/unit-once.test.mjs`、`test/unit-srLog.test.mjs`、`test/unit-timer.test.mjs` 之 `funGetCurrent` 若用舊寫法會於讀取既有數據處拋錯而轉紅(修前 10 案紅、修後 14 案綠) | 已做 |
| R-WS-02 | 需求依賴 `wsemi` ≥ 1.9.80(`package.json` 之 `dependencies`);舊版 wsemi 遇物件之第 2 參數視為無效層數而取 1 層,故本庫之寫法於新舊版皆為第 1 層,但升版後才有「數字即拋錯」之保護 | `package.json` 之 `wsemi` 版本範圍 | 已做 |

## 2. `fdDwCurrent` 之更新(結束前依本輪結果)

> 需求出處:使用端回報(處理失敗之項亦被同步進 `fdDwCurrent`,以其為比對基準者永不重試)。前提:`w-data-scheduler` ≥ 1.0.77,單項失敗不中止本輪,本輪結果 `{ success: { add, modify, remove }, failed, msgCancel }` 交 `funBeforeEnd` 與 `end` 事件。
> 站點盤點指令:`git grep -nE "fsSyncFolder|fsCopyFile|fsDeleteFile|funBeforeEndNec|funBeforeEndCall" -- src`;寫入或刪除 `fdDwCurrent` 內容之呼叫只限 `funBeforeEndNec`(完全同步)與 `moveItems`(逐項搬移)。
> 判定與轉錯之盤點指令(R-DW-05):`git grep -nE "getFpItem|isFileName|isPathInside|chkFsResult|fsIs(File|Folder)|path\.|lstat|isDirectory|\.error\b" -- src`;`getFpItem` 為本庫唯一以主鍵值組路徑之處,本庫之 `.error` 只剩紀錄通道名稱,不直接讀結果物件。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-DW-01 | 只讓處理成功之項進 `fdDwCurrent`:①`msgCancel` 非空字串(或未收到結果)時不同步;②完成判定只取正向證據:成功項總數(add+modify+remove)等於比對完成事件之 `numRemove+numAdd+numModify` 時,`fsSyncFolder(fdDwAttime, fdDwCurrent)` 完全同步;比對數未取得即視為未全部成功;③其餘(有失敗或未處理之項)僅逐項搬移成功項,不做資料夾同步,其他檔案維持前次內容(新增失敗者不出現、變更失敗者保留舊版、刪除失敗者不刪) | `test/unit-syncCurrent.test.mjs`(組合 64 格、取消 7 種、中途中止、重試至成功、防抖) | 已做 |
| R-DW-02 | 逐項搬移以第 1 層之 `<主鍵值>.json` 對應各項:刪除項先刪(`fdDwCurrent`),新增與變更項後複製(`fdDwAttime` → `fdDwCurrent`);檔名與路徑不合 R-DW-05 者不操作;找不到數據檔(含不合者)之成功項不搬,仍留在本輪結果之 `success`,發 1 筆 `warn` 事件 `move-data-to-current`(`num`、固定訊息,不含主鍵值與路徑),紀錄通道與監聽函數之錯誤依 R-DW-04 隔離;單項複製或刪除錯誤不中止其餘項,末了拋第 1 個錯誤(結束前階段記 `error`,不呼叫使用端 `funBeforeEnd`) | 同上(整批單檔、缺檔、路徑分隔字元、大小寫改名、複製與刪除失敗、warn 通道) | 已做 |
| R-DW-03 | `funBeforeEnd` 以排程器交來之本輪結果呼叫使用端 `funBeforeEnd(結果)`,呼叫時 `fdDwCurrent` 已更新完畢;`end` 事件與其他事件照樣往上傳;不設相容選項(原則 14) | `test/unit-syncCurrent.test.mjs`(結果與時點);`test/unit-srLog.test.mjs`(單項失敗之事件序列與 warn、console) | 已做 |
| R-DW-05 | 本庫不自寫名稱、路徑、資料夾判定與結果物件轉錯,一律用 `wsemi`(≥ 1.9.86):①`<主鍵值>.json` 之檔名以 `isFileName`(預設平台規則,不給 `platform`、不開 `win32Strict`)、組出之路徑以 `isPathInside(資料夾, 路徑)` 判定,任一不合即不以該路徑呼叫任何檔案函數;新增與變更項之來源與目標兩路徑皆須合;不合者依 R-DW-02 之「找不到數據檔」處置,不取消本輪、不另列 `failed`;②資料夾判定用 `fsIsFolder`,不以 `lstat().isDirectory()` 自寫;③檔案函數之結果物件以 `chkFsResult` 轉錯,訊息固定為 `failed to delete data file from fdDwCurrent`、`failed to copy data file to fdDwCurrent`(系統錯誤碼在 `code`,不帶路徑與原訊息) | `test/unit-syncCurrent.test.mjs`:Windows 規則與非 Windows 規則(以暫時取代 `process.platform` 注入)之表列、保留裝置名照常、一般主鍵值照常、冒號之資料流、磁碟機代號資料夾(只有 `isPathInside` 能擋)、複製／刪除／兩者皆失敗之固定訊息與錯誤碼、防抖刪除之標記寫不入(排程器列 `failed`) | 已做 |

## 3. 使用端紀錄函數與監聽函數之錯誤隔離

> 需求出處:排程第 709、710 項(排程器端紀錄函數與監聽函數之拋錯隔離),本庫下游配合。依賴:`w-data-scheduler` ≥ 1.0.79。
> 站點盤點指令:`git grep -nE "srLog|\.emit\(|evEmit|fun(AfterStart|BeforeEnd)Call" -- src`。本庫自己呼叫使用端函數之處只有 `emitWarn`(搬移之 `warn` 事件與紀錄)與使用端階段函數之轉呼叫;其餘函數與 `srLog` 之呼叫由排程器負責。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-DW-04 | ①呼叫 `srLog.<level>` 一律經 `callSrLog`:有函數才呼叫,同步拋錯與回傳 thenable 之 reject 皆接住、不等待,`useShowLog` 時以固定訊息 `srLog.<level> failed` 輸出 console(不回顯原錯誤);console 本身拋錯不外拋。②本庫派發 `change` 事件一律經 wsemi `evEmit`:有 `error` 監聽者時原錯誤交其處理;否則 console(`useShowLog`,`<事件名> listener failed`,憑證由 wsemi 遮)與 `srLog.error({ event: 'listener-error', name, msg })`;`error` 監聽函數亦拋錯時兩者皆紀錄;不影響 `srLog.warn` 與結束前階段。③`async` 監聽函數之 reject 不攔截(與排程器、wsemi 一致)。④`funAfterStart`、`funBeforeEnd` 之錯誤不另包,交排程器依階段處理 | `test/unit-syncCurrent.test.mjs` 之紀錄函數失效(四種形式 × `useShowLog`)、console 拋錯、監聽函數拋錯、階段函數失效各案(以暫時接管 `unhandledRejection` 觀察,附正例案);憑證遮罩接線另以 wsemi `_diagCases` 之 T07、K09 驗(跨套件規格〈診斷輸出與遮罩〉D5) | 已做 |

## 4. 選項讀取、資料夾關係與建夾(R-OPT-01～03)

> 需求出處:排程第 729 項(工作資料夾相同或互相包含無提示)與跨套件輸入檢測規格(K3 例外之鍵嚴格讀取、V19 訊息)。
> 站點盤點指令:`git grep -nE "getOptReader\(|rd\.(strict|strictInt|strictPath|read)\(|rd\('|reqFun\('|get\(opt\b" -- src`;2026-12-22 為 18 列:`getOptReader` 1、讀取 17(其中 `reqFun` 之定義 1、呼叫 5),`get(opt` 0。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-OPT-01 | 選項一律經 wsemi `getOptReader`(名稱 `'w-dwdata-builder WDwdataBuilder'`;只讀自有屬性、每鍵一次;`opt` 未給或 `null` 為全部未給,非一般物件拒),不得以 `get(opt, …)` 讀。嚴格讀取(給了而無效即 reject,`undefined`、`null` 取預設):`keyId`(非空白字串,預設 `'id'`)、五個資料夾(`strictPath`＋`nonBlank`)、`timeToleranceRemove`(`strictInt`、`min: 0`,預設 0)、`funAfterStart`、`funBeforeEnd`(給了須為函數);`funDownload`、`funGetCurrent`、`funAdd`、`funModify`、`funRemove` 必須。`useShowLog` 無效取 `true`;`srLog` 逐一函數判斷 | `test/unit-opt.test.mjs`(opt 本身、必須之函數、階段函數、`timeToleranceRemove`、`keyId`、資料夾選項、`useShowLog` 與 `srLog`) | 已做 |
| R-OPT-02 | 次序:全部選項檢測 → 資料夾關係 → 建立資料夾 → 呼叫排程器;檢測不過不得留下任何新建之資料夾。五個資料夾任兩個相同或互相包含即 reject `invalid working folders: they must not be the same or contain one another`,依**實際位置**判定(wsemi `fsIsPathOverlap`,2026-12-22 起;原只比路徑文字而漏判經連結落在其內者),不自寫判定;任一夾之實際位置無從判定(懸空連結、狀態讀取遭拒)即 reject `invalid working folders: they must be paths whose real location can be read`,不得當成沒有重疊;兩訊息皆不帶路徑、無 `code` | `test/unit-opt.test.mjs`〈資料夾相同或互相包含〉(10 組 × 相同、前含後、後含前、經連結落在其內之兩個方向;兩連結指向同一夾;尚不存在而經連結落在其內;五鍵之懸空連結;同一夾之他寫法;名稱前綴相同、兄弟、經連結而實際互不相干者須放行) | 已做 |
| R-OPT-03 | 本庫建立之四個資料夾(`fdDwAttime`、`fdDwCurrent`、`fdTaskCpActualSrc`、`fdTaskCpSrc`):已可作為資料夾使用(含指向資料夾之連結)者不動;建立不成即 reject `invalid <鍵名>: can not be created or used as a folder`,系統錯誤碼於 `code`、不帶路徑、無其他屬性;已建立者不回收。`fdTagRemove` 由排程器於啟用刪除防抖時建立 | `test/unit-opt.test.mjs`〈資料夾建不起來〉(檔案占位、上層為檔案、EPERM;`lstat` 一時讀不到仍放行,`stat` 讀不到則由 R-OPT-02 拒絕);`〈資料夾選項〉`之既有夾與連結 | 已做 |

- 已知限制(R-OPT-02):只於建構當下判定,之後連結被改指向他處者不在其內;`fdDwAttime` 與 `fdDwCurrent` 一對另由每輪之 `fsSyncFolder` 以實際路徑檢查。
