# w-dwdata-builder 回饋

> 任務中發現之自有套件、全域技能、全域設定之調整與抽提提案。一條一列,只增不改;處置結果另記一列並寫明承接哪一列。回饋是紀錄與提案,實際修改走通報管道。

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-11-26 | 全域技能 | role-coder-for-test(references/pre-red-baseline.md、§10 第 4 點) | 以鏡像根跑修前版(對新相依大量失敗)之 mocha 時,各案之假伺服器未關而使 mocha 印完結果後不退出,測試鎖與 `quiet-run` 被占約 10 分鐘;建議於「修前版／變異鏡像根」之指令範本加 `--exit`(正式全套不加),並註明自己所起之卡住行程須確認為自己所起後以行程樹終止、回驗已消失 | w-dwdata-ftp 修前版 80 案(7 綠、73 紅)結果印出後 mocha 未退出,約 10 分鐘後由自己終止 |
| 2026-11-26 | 全域技能 | role-coder-for-test(§1 第 6 點、§10) | 站點之消費端不濾資料夾即逐項讀檔(`JSON.parse(fs.readFileSync(path))`)時,第 1 層列舉與窮舉列舉於黑箱下等價(第 1 層有子資料夾即皆因讀取資料夾而失敗),層數語意無法由結果分辨;建議補「層數語意無法黑箱分辨時」一節:以 `fs.readFileSync` 替身(只攔截被列舉資料夾之下之路徑、對資料夾回傳固定內容、其餘委託原函數)觀察列舉所交出之項目,並以「省略第 2 參數」「層數 2」兩變異證明有鑑別力 | w-dwdata-tweq、w-dwdata-tweqod 之 `test/unit-levelLimit.test.mjs` |
| 2026-11-28 | 自有套件 | w-data-scheduler | 本輪結果 `{ success, failed, msgCancel }` 不含比對出之項數或「逐項處理已跑完」之旗標;主階段可在 `msgCancel` 為空、`failed` 為空下中途中止(逐項取主鍵拋錯、取消路徑之 `console.log` 拋錯),呼叫端要判定「本輪全部成功」須另監聽比對完成事件核對項數;建議結果物件加比對項數(如 `num: { remove, add, modify }`)或完成旗標 | `w-data-scheduler` 1.0.77 `src/WDataScheduler.mjs` 之 `resRound`(約 :615)與 `stageMain().catch(() => {})`(約 :1120);本庫 `test/unit-syncCurrent.test.mjs`「逐項處理中途中止」「比對未完成」兩案 |
| 2026-11-28 | 全域技能 | role-coder-for-test(references/sandbox-run.md) | 建議增「下游連動之唯讀實跑」:把下游之 `src`、`test`、`package.json` 複製到本庫暫存夾,以 `module.registerHooks` 將裸名匯入指回下游原套件解析、只替換被驗之依賴,分「現裝」「只升依賴」「依賴＋本庫修後」三組合跑,紅案名單比對即可歸因;不寫下游 repo,且比讀碼推論可靠 | 本輪實跑:後兩組合之紅案名單逐案相同,確認紅案皆由依賴升版造成 |
| 2026-11-29 | 自有套件 | wsemi(或 w-data-scheduler 匯出) | 「呼叫使用端紀錄函數:同步拋錯與 thenable reject 皆接住、固定訊息、不等待」及「監聽函數錯誤之 console＋`srLog.error` `listener-error` 紀錄格式」已在排程器與本庫各寫一份(下游另有同形);建議抽為 wsemi 共用函數(或由排程器匯出),免各套件各自複寫、各自漏接 | `w-data-scheduler` 1.0.79 `src/WDataScheduler.mjs` 之 `callSrLog`、`logListenerError`;本庫 `src/WDwdataBuilder.mjs` 之同名函數 |
| 2026-11-29 | 全域技能 | role-coder-for-test(§8 或 §1) | 建議補「驗無未處理之 rejection」之作法:mocha 預設把未處理之 rejection 轉為某一測試之失敗(歸屬與訊息不定),應在案內暫時接管 `unhandledRejection` 監聽、讓出一個 macrotask 後斷言,並附正例案證明偵測器有效;使用者視角另以子行程看離開碼 | 本庫 `test/unit-syncCurrent.test.mjs` 之 `watchUnhandled`;改前版以子行程跑離開碼 1、改後 0 |
| 2026-11-29 | 自有套件 | w-data-scheduler | 刪除防抖之待刪標記檔名取自主鍵值而未經單一檔名與路徑之判定;建議比照 wsemi `isFileName`＋`isPathInside`,不合者依逐項失敗處置 | `w-data-scheduler` 1.0.79 `src/WDataScheduler.mjs` 之 `addTagCore`、`checkTagCore`、`releaseTagCore` |
| 2026-11-29 | 自有套件 | w-data-scheduler | 任務紀錄資料夾不可用而於開始階段中止之輪,`end` 結果之 `msgCancel` 為空、`failed` 為空,與「無事可做之成功輪」無法由結果分辨;建議開始階段之錯誤亦設 `msgCancel`。另任務紀錄檔損毀時各項每輪失敗,建議於開始階段檢出並中止(不先呼叫使用端函數) | `w-data-scheduler` 1.0.79 `coreDetect` 之 `fsTaskCp` 呼叫(約 :744～:765)與其 `.catch`(約 :1217);`wsemi` 1.9.86 之任務紀錄行為 |
| 2026-11-29 | 自有套件 | wsemi | `fsCopyFileCore` 非同步分支於寫入流建構子同步拋錯時銷毀讀取流,但尚未掛 `error` 監聽;其後開檔失敗(如來源已刪)即成未處理之 `error` 事件。建議銷毀前先掛空的 `error` 監聽(僅注入之 fs 會同步拋,低優先) | `wsemi` 1.9.86 `src/fsCopyFileCore.mjs:77-106`;以替身重現一次 |
| 2026-11-29 | 全域技能 | role-coder-for-test(§10)、派工任務書範本 | 「某類輸入依本庫既有處置列 failed」之通用派工字句,於各套件既有處置不同時前提不成立(本庫之既有處置是不搬移並發 warn);任務書建議寫「依本庫既有處置(以帳本條號指明)」,不預寫處置結果 | 本輪任務書之〈共通〉與規則帳本 R-DW-02 |
