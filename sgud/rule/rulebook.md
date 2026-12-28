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

> 需求出處:使用端回報(處理失敗之項亦被同步進 `fdDwCurrent`,以其為比對基準者永不重試)。前提:`w-data-scheduler` ≥ 1.0.77,單項失敗不中止本輪,本輪結果 `{ success: { add, modify, remove }, failed, msgCancel, compare }` 交 `funBeforeEnd` 與 `end` 事件(`compare` 自 1.0.108 起,本庫以之為下限)。
> 站點盤點指令:`git grep -nE "fsSyncFolder|fsCopyFile|fsDeleteFile|funBeforeEndNec|funBeforeEndCall" -- src`;寫入或刪除 `fdDwCurrent` 內容之呼叫只限 `funBeforeEndNec`(完全同步)與 `moveItems`(逐項搬移)。2026-12-28 實跑為 14 列,其中寫入或刪除之呼叫 3 處:`fsSyncFolder`、`fsCopyFileSafe`、`fsDeleteFile` 各 1。
> 判定與轉錯之盤點指令(R-DW-05、R-DW-06):`git grep -nE "getFpItem|isFileName|isPathInside|chkFsResult|fsIs(File|Folder)|fsGetEntryKind|existsSync|path\.|lstat|isDirectory|\.error\b" -- src`;`getFpItem` 為本庫唯一以主鍵值組路徑之處,本庫之 `.error` 只剩紀錄通道名稱;直接讀結果物件者只有 `isItemFile` 之 `get(r, 'error.code')` 1 處(R-DW-06 之例外)。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-DW-01 | 只讓處理成功之項進 `fdDwCurrent`:①`msgCancel` 非空字串(或未收到結果)時不同步;②完成判定只取正向證據:成功項總數(add+modify+remove)等於本輪結果之 `compare.numRemove+numAdd+numModify` 時,`fsSyncFolder(fdDwAttime, fdDwCurrent)` 完全同步;`compare` 為 `null`(未完成比對)即視為未全部成功(現行排程器於此情形之 `msgCancel` 皆非空而先由①擋下,此判定為防禦);比對數只取自排程器交來之本輪結果,**不得取自事件或紀錄**(事件物件屬使用端,其監聽函數可被移除,紀錄之內容可被改動,全部成功之輪會因此不完全同步而無任何提示);③其餘(有失敗或未處理之項)僅逐項搬移成功項,不做資料夾同步,其他檔案維持前次內容(新增失敗者不出現、變更失敗者保留舊版、刪除失敗者不刪) | `test/unit-syncCurrent.test.mjs`(組合 64 格、取消 7 種、中途中止、重試至成功、防抖、移除 `change` 或全部監聽函數、`srLog.info` 改動所收之紀錄) | 已做 |
| R-DW-02 | 逐項搬移以第 1 層之 `<主鍵值>.json` 對應各項:刪除項先刪(`fdDwCurrent`),新增與變更項後複製(`fdDwAttime` → `fdDwCurrent`),複製一律用 `wsemi` 之 `fsCopyFileSafe`(同夾暫存檔再改名就位,與 `fsSyncFolder` 之就位一致),不用就地覆寫之 `fsCopyFile`:失敗時目標維持前次內容且不留暫存檔,目標為連結者拒收而不經連結寫入其指向(目標之種類由該函數判,本庫不另查),目標被其他程式開著(Windows)而重試後仍不能改名者為複製失敗,不退而就地覆寫;檔名與路徑不合 R-DW-05 者不操作;找不到數據檔(含不合者;狀態讀不到者不屬之,依 R-DW-06)之成功項不搬,仍留在本輪結果之 `success`,發 1 筆 `warn` 事件 `move-data-to-current`(`num`、固定訊息,不含主鍵值與路徑),紀錄通道與監聽函數之錯誤依 R-DW-04 隔離;單項複製或刪除錯誤不中止其餘項,末了拋第 1 個錯誤(結束前階段記 `error`,不呼叫使用端 `funBeforeEnd`) | 同上(整批單檔、缺檔、路徑分隔字元、大小寫改名、複製與刪除失敗、寫到一半失敗、目標為連結、檔名 255 字元、warn 通道) | 已做 |
| R-DW-03 | `funBeforeEnd` 以排程器交來之本輪結果呼叫使用端 `funBeforeEnd(結果)`,呼叫時 `fdDwCurrent` 已更新完畢;`end` 事件與其他事件照樣往上傳;不設相容選項(原則 14) | `test/unit-syncCurrent.test.mjs`(結果與時點);`test/unit-srLog.test.mjs`(單項失敗之事件序列與 warn、console) | 已做 |
| R-DW-05 | 本庫不自寫名稱、路徑、資料夾判定與結果物件轉錯,一律用 `wsemi`(≥ 1.9.86):①`<主鍵值>.json` 之檔名以 `isFileName`(固定給 `{ platform: 'win32', win32Strict: true }`:同一份數據於各平台之結果須相同,跨套件規格〈輸入參數之檢測機制〉S4)、組出之路徑以 `isPathInside(資料夾, 路徑)` 判定,任一不合即不以該路徑呼叫任何檔案函數;新增與變更項之來源與目標兩路徑皆須合;不合者依 R-DW-02 之「找不到數據檔」處置,不取消本輪、不另列 `failed`;②資料夾判定用 `fsIsFolder`,不以 `lstat().isDirectory()` 自寫;③檔案函數之結果物件以 `chkFsResult` 轉錯,訊息固定為 `failed to delete data file from fdDwCurrent`、`failed to copy data file to fdDwCurrent`(系統錯誤碼在 `code`,不帶路徑與原訊息) | `test/unit-syncCurrent.test.mjs`:表列之字元與保留裝置名於 Windows 與非 Windows(以暫時取代 `process.platform` 注入)皆拒、一般主鍵值照常、冒號之資料流、磁碟機代號資料夾(只有 `isPathInside` 能擋)、複製／刪除／兩者皆失敗之固定訊息與錯誤碼、防抖刪除之標記寫不入(排程器列 `failed`) | 已做 |
| R-DW-06 | 讀不到狀態者不得當成找不到數據檔:逐項搬移之數據檔有無只由 `moveItems` 內之 `isItemFile` 判定,以 `fsGetEntryKind` 取種類並經 `keepError`(`chkFsResult`)轉錯。`'file'` 才搬移;`'none'`、`'folder'`、`'link'`、`'other'` 與組不出路徑者(R-DW-05)計入 `num`;狀態讀不到(權限、占用等)者記為該項失敗,訊息同該項之刪除或複製,不計入 `num`,其餘項照常,末了依 R-DW-02 拋第 1 個錯誤;`fdDwCurrent` 內該項維持前次內容,不另加重試,補做之時點見本節末〈補做之前提〉。不得以 `fsIsFile` 判定(讀不到時與不存在同為 `false`)。**例外**:錯誤碼為 `ENAMETOOLONG`(`<主鍵值>.json` 之名稱或路徑超過檔案系統上限)者視為 `'none'` 而計入 `num`,以錯誤碼判定而不自行計算長度:這樣的數據檔不可能存在,重試亦不會改變,當成讀不到會使一個主鍵令其後每輪皆失敗而不呼叫 `funBeforeEnd`。站點全集(2026-12-25 實跑上列盤點指令):`fsGetEntryKind` 1 處(`isItemFile`,呼叫 2 站:刪除項、新增與變更項),已套;`fsIsFile`、`existsSync` 0;`fsIsFolder` 1 處(`prepFolder`)**刻意不改**——讀不到時改走建夾,既有夾不動,建不成即拒絕建構(R-OPT-03),不據以刪除或覆寫;另 3 列為 JSDoc 範例內使用端清空示範資料夾之寫法,非本庫執行之程式 | `test/unit-syncCurrent.test.mjs`:三類項 × `EPERM`、`EBUSY` 之讀不到(該項維持前次、不發搬移 `warn`、固定訊息與 `code`、不呼叫 `funBeforeEnd`、下一輪補做);同輪另有缺檔者各依其處置而只拋第 1 個錯誤;不存在與為資料夾者之對照;主鍵過長(真檔案系統之路徑上限、以替身模擬單一名稱上限)之新增項與刪除項計入 `num`、`funBeforeEnd` 每輪照常被呼叫、其餘項照常搬移 | 已做 |

- 完全同步(R-DW-01 ②)於 `fdDwCurrent` 本身之狀態讀不到時,結果由 `wsemi` 之 `fsSyncFolder` 決定:低於 1.9.128 之版本視為目標不存在而整份複製,**不刪已移除項之檔**,該輪仍視為正常並呼叫 `funBeforeEnd`(實測;前次數據由 `fdDwCurrent` 讀回者下一輪再判為刪除而補刪,`funRemove` 因此多呼叫一次;前次數據由他處提供者該檔留在 `fdDwCurrent`,至下一次完全同步為止);1.9.128 起改為拋錯,該輪記 `proc-callfun-beforeEnd` 之 `error`、不呼叫 `funBeforeEnd`、`fdDwCurrent` 不變,補做之時點見下項。本庫不自行另判。來源 `fdDwAttime` 或其內之項讀不到時為拋錯或無影響,不會使 `fdDwCurrent` 之檔被誤刪。對應測試:`test/unit-syncCurrent.test.mjs`〈全部成功之輪而 `fdDwCurrent` 之狀態讀不到〉2 案,依已安裝之 `wsemi` 版本啟用,低於 1.9.128 者略過。
- **補做之前提**:逐項搬移或完全同步失敗時,使用端函數已成功而該項未進 `fdDwCurrent`。前次數據由 `fdDwCurrent` 讀回者,下一輪再比對出同一差異而補做(使用端函數再呼叫一次);由他處(如使用端資料庫)提供者比對不出差異,不補做,至該項再有變更並處理成功之輪(逐項搬移,同輪另有失敗項亦同),或下一次有差異且全部成功之輪(完全同步)才補回,其間各輪 `funBeforeEnd` 照常被呼叫(實測)。上列測試之「下一輪補做」,其前次數據皆由 `fdDwCurrent` 讀回。
- **改名就位之界限**(R-DW-02;2026-12-28 實跑,Windows):①目標為唯讀且另有硬連結者,就地覆寫(`wsemi` `fsCopyFile`)會先移除該名稱而成功,`fsCopyFileSafe` 為 `EPERM` 之複製失敗;只是唯讀者兩者皆 `EPERM`。②目標與來源本即同一檔(硬連結,或連結指向 `fdDwAttime` 內之來源)者視為成功而不寫,不判為連結:內容已為本輪之數據。③行程於複製中途被終止者可能留下 `.tmp` 檔,逐項搬移不清理他次留下之檔,由下一次完全同步移除;故 `funGetCurrent` 須只讀 `.json` 檔(R-EX-01)。

## 3. 使用端紀錄函數與監聽函數之錯誤隔離

> 需求出處:排程第 709、710 項(排程器端紀錄函數與監聽函數之拋錯隔離),本庫下游配合。依賴:`w-data-scheduler` ≥ 1.0.79。
> 站點盤點指令:`git grep -nE "srLog|\.emit\(|evEmit|fun(AfterStart|BeforeEnd)Call" -- src`。2026-12-28 實跑為 24 列,其中呼叫 `srLog` 之處 1(`callSrLog` 內)、派發事件之處 1(`emitWarn` 內之 `evEmit`)。本庫自己呼叫使用端函數之處只有 `callSrLog`(排程器之紀錄經 `srLogSdr` 轉交、搬移之 `warn`、`listener-error`)、`emitWarn` 之事件與使用端階段函數之轉呼叫;其餘函數之呼叫由排程器負責。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-DW-04 | ①呼叫 `srLog.<level>` 一律經 `callSrLog`:有函數才呼叫,同步拋錯與回傳 thenable 之 reject 皆接住、不等待,`useShowLog` 時以固定訊息 `srLog.<level> failed` 輸出 console(不回顯原錯誤);console 本身拋錯不外拋。②本庫派發 `change` 事件一律經 wsemi `evEmit`:有 `error` 監聽者時原錯誤交其處理;否則 console(`useShowLog`,`<事件名> listener failed`,憑證由 wsemi 遮)與 `srLog.error({ event: 'listener-error', name, code, msg })`(`code` 只於原錯誤有非空字串代碼時帶,取自 `evEmit` 交來之已遮憑證拷貝;欄位同排程器);`error` 監聽函數亦拋錯時兩者皆紀錄;不影響 `srLog.warn` 與結束前階段。③監聽函數回傳之原生 Promise(如 `async` 監聽函數)被 reject 者同②處置,由 `evEmit` 攔截,本庫不另包。④`funAfterStart`、`funBeforeEnd` 之回傳值一律 `await`(含非原生 Promise 之 thenable,不以 `ispm` 判定),其錯誤不另包,交排程器依階段處理 | `test/unit-syncCurrent.test.mjs` 之紀錄函數失效(四種形式 × `useShowLog`)、console 拋錯、監聽函數拋錯與被 reject(有無代碼、代碼含憑證、有無 `error` 監聽者、`change` 與 `end`)、階段函數失效各案(以暫時接管 `unhandledRejection` 觀察,附正例案);憑證遮罩接線另以 wsemi `_diagCases` 之 T07、K09 驗(跨套件規格〈診斷輸出與遮罩〉D5) | 已做 |

## 4. 選項讀取、資料夾關係與建夾(R-OPT-01～03)

> 需求出處:排程第 729 項(工作資料夾相同或互相包含無提示)與跨套件輸入檢測規格(K3 例外之鍵嚴格讀取、V19 訊息)。
> 站點盤點指令:`git grep -nE "getOptReader\(|rd\.(strict|strictInt|strictPath|read)\(|rd\('|reqFun\('|get\(opt\b" -- src`;2026-12-22 為 18 列:`getOptReader` 1、讀取 17(其中 `reqFun` 之定義 1、呼叫 5),`get(opt` 0。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-OPT-01 | 選項一律經 wsemi `getOptReader`(名稱 `'w-dwdata-builder WDwdataBuilder'`;只讀自有屬性、每鍵一次;`opt` 未給或 `null` 為全部未給,非一般物件拒),不得以 `get(opt, …)` 讀。嚴格讀取(給了而無效即 reject,`undefined`、`null` 取預設):`keyId`(非空白字串,預設 `'id'`)、五個資料夾(`strictPath`＋`nonBlank`)、`timeToleranceRemove`(`strictInt`、`min: 0`,預設 0)、`funAfterStart`、`funBeforeEnd`(給了須為函數);`funDownload`、`funGetCurrent`、`funAdd`、`funModify`、`funRemove` 必須。`useShowLog` 無效取 `true`;`srLog` 逐一函數判斷 | `test/unit-opt.test.mjs`(opt 本身、必須之函數、階段函數、`timeToleranceRemove`、`keyId`、資料夾選項、`useShowLog` 與 `srLog`) | 已做 |
| R-OPT-02 | 次序:全部選項檢測 → 資料夾關係 → 建立資料夾 → 呼叫排程器;檢測不過不得留下任何新建之資料夾。五個資料夾任兩個相同或互相包含即 reject `invalid working folders: they must not be the same or contain one another`,依**實際位置**判定(wsemi `fsIsPathOverlap`,2026-12-22 起;原只比路徑文字而漏判經連結落在其內者),不自寫判定;任一夾之實際位置無從判定(懸空連結、狀態讀取遭拒)即 reject `invalid working folders: they must be paths whose real location can be read`,不得當成沒有重疊;兩訊息皆不帶路徑、無 `code` | `test/unit-opt.test.mjs`〈資料夾相同或互相包含〉(10 組 × 相同、前含後、後含前、經連結落在其內之兩個方向;兩連結指向同一夾;尚不存在而經連結落在其內;五鍵之懸空連結;同一夾之他寫法;名稱前綴相同、兄弟、經連結而實際互不相干者須放行) | 已做 |
| R-OPT-03 | 本庫建立之四個資料夾(`fdDwAttime`、`fdDwCurrent`、`fdTaskCpActualSrc`、`fdTaskCpSrc`):已可作為資料夾使用(含指向資料夾之連結)者不動;建立不成即 reject `invalid <鍵名>: can not be created or used as a folder`,錯誤碼於 `code`(系統錯誤碼;位置被檔案占用者於 `wsemi` 1.9.128 起為 `ENOTDIR`,原無 `code`)、不帶路徑、無其他屬性;已建立者不回收。兩個任務紀錄資料夾之狀態讀不到(`lstat` 遭拒)者,`wsemi` 1.9.128 起由排程器以同一訊息帶系統錯誤碼 reject,原照常執行。`fdTagRemove` 由排程器於啟用刪除防抖時建立 | `test/unit-opt.test.mjs`〈資料夾建不起來〉(檔案占位、上層為檔案、EPERM;`lstat` 一時讀不到仍放行,`stat` 讀不到則由 R-OPT-02 拒絕);`〈資料夾選項〉`之既有夾與連結 | 已做 |

- 已知限制(R-OPT-02):只於建構當下判定,之後連結被改指向他處者不在其內;`fdDwAttime` 與 `fdDwCurrent` 一對另由每輪之 `fsSyncFolder` 以實際路徑檢查。

## 5. 公開之範例(R-EX-01)

> 需求出處:2026-12-28 外審(範例之寫法與文件所要求者不符,照抄即遇到)。
> 站點:README〈Example〉與〈用法〉、`src/WDwdataBuilder.mjs` 之 `@example`、根目錄 `g.mjs`、`g_timer.mjs`。前三處之 Example 內容相同,改一處須同改。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-EX-01 | 範例照抄即可執行,且合於文件對使用端之要求:①`funDownload` 寫入前清空 `fdDwAttime`;②`funGetCurrent` 只讀第 1 層之 `.json` 檔,略過資料夾與其他檔;③建構被拒時使用端得到原錯誤,不於接住後續用不存在之回傳物件;④範例內註解所列之輸出與實際執行相同 | `test/unit-example.test.mjs`:取出 README〈Example〉〈用法〉、JSDoc、`g.mjs` 之原文,於空資料夾以子行程執行(`g_timer.mjs` 為長時間示範,不在其內,改動時人工對照) | 已做 |
