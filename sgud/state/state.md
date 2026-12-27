# w-dwdata-builder 狀態(現況)

> 只記現況,不寫過程(過程見經驗)。規則見 `sgud/rule/rulebook.md`。

## 1. wsemi 列舉函數之第 2 參數遷移(R-WS-01、R-WS-02)

- 2026-11-26 完成:依賴升至 `wsemi` ^1.9.80、`w-data-scheduler` ^1.0.73、`w-package-tools` ^1.1.32(devDependencies)。
- 本庫 `src` 無實際列舉呼叫(只有 JSDoc 範例);既有數據之列舉由使用端之 `funGetCurrent` 負責。站點全集(皆已為 `fsTreeFolder(fdDwCurrent, { levelLimit: 1 })`,語意為只列第 1 層,與舊寫法一致):
  - `src/WDwdataBuilder.mjs:129`(JSDoc 範例)
  - `README.md:93`(範例)
  - `g.mjs:71`、`g_timer.mjs:225`(根目錄範例)
  - `test/unit-once.test.mjs:80`、`test/unit-srLog.test.mjs:143`、`test/unit-timer.test.mjs:234`
- 當時之測試(3 檔 14 案)全綠;同批測試以舊寫法對 wsemi 1.9.80 執行為 10 案紅、4 案綠。現行案數見第 4 節。
- 已知缺口:無。測試用之 `fdDwCurrent` 只含檔案、無子資料夾,故既有測試無法分辨「第 1 層」與「窮舉」,此為使用端回呼之用法,非 `src` 行為。

## 2. 只讓處理成功之項進 `fdDwCurrent`(R-DW-01～03)

- 2026-11-28 完成,已提交(`f13f8ba`);依賴 `w-data-scheduler` 之現行版本見第 3 節。
- 實作:`src/WDwdataBuilder.mjs` 之 `funBeforeEndNec`(依本輪結果)、`moveItems`(逐項)、`getFpItem`(主鍵值對檔名,現行判定見第 4 節)、比對完成事件之監聽(`numCompared`)。
- 逐項搬移時數據檔之狀態讀不到者(R-DW-06;2026-12-25,晚於 1.1.74,未發布):為該項失敗(固定訊息與 `code`),不計入找不到數據檔之 `num`,`fdDwCurrent` 內該項維持前次(補做之時點見下列已知限制);主鍵過長而使 `<主鍵值>.json` 之名稱或路徑超過檔案系統上限者為例外,屬找不到數據檔。實作為 `moveItems` 內之 `isItemFile`(`wsemi` `fsGetEntryKind`);README〈Breaking changes〉與 JSDoc 已載明。
- README〈Breaking changes〉與 JSDoc 已載明行為改變;不設相容選項。
- 測試:現行案數見第 4 節。
- 使用端(唯讀實跑):部分使用端套件之測試斷言舊事件序列,係升 `w-data-scheduler` 1.0.77 所致;以本庫改動前與改動後分別實跑,紅案相同。
- 已知限制:
  - 有失敗或未處理項之輪,未按 `<主鍵值>.json` 存放之數據(整批單檔、主鍵值不能作為單一檔名、子資料夾)不更新 `fdDwCurrent`;前次數據由 `fdDwCurrent` 讀回者下輪全部重新處理(至少一次語意,不遺失)。
  - 逐項搬移或完全同步失敗而未進 `fdDwCurrent` 之項(使用端函數已成功):前次數據由 `fdDwCurrent` 讀回者下一輪補做;由他處提供者比對不出差異,至該項再有變更並處理成功之輪,或下一次有差異且全部成功之輪(完全同步)才補回(帳本第 2 節〈補做之前提〉)。
  - 檔名不分大小寫之檔案系統上,僅大小寫不同之兩主鍵共用同一數據檔(下載端本即互相覆寫)。

## 3. 紀錄函數與監聽函數之錯誤隔離(R-DW-04)

- 2026-11-29 完成,已提交(`7ed264e`,版本 1.1.48);依賴 `w-data-scheduler` ^1.0.79。
- 實作:`src/WDwdataBuilder.mjs` 之 `callSrLog`、`warnSrLogFail`、`logListenerError`、`reportListenerError`、`emitWarn`。
- README〈Breaking changes〉與 JSDoc 已載明行為改變(含排程器之憑證遮罩、壞刪除標記之處理、`wsemi` 1.9.85 之資料夾限制)。
- 測試:現行案數見第 4 節。
- 已知限制:
  - `async` 監聽函數之 reject 不攔截(同排程器)。
  - 非原生 Promise 之 thenable 由使用端之 `funAfterStart`、`funBeforeEnd` 回傳時,本庫不等待(沿用 `ispm` 之判定,本輪未改)。
  - `fdDwAttime` 含連結者,或 `fdDwAttime` 與 `fdDwCurrent` 經連結實際相同或互相包含者(建構當下即重疊者於建構時即拒,第 5 節),全部成功之輪之完全同步被 `wsemi` 拒收,記 `proc-callfun-beforeEnd` 之 `error`。

## 4. 檔名、路徑判定與結果轉錯改用 `wsemi`(R-DW-05)

- 2026-11-29 完成,版本 1.1.72 已含。
- 實作:`src/WDwdataBuilder.mjs` 之 `getFpItem`(`isFileName`＋`isPathInside`)、`moveItems`(`chkFsResult`、固定訊息、來源與目標皆判);本庫自寫之名稱、路徑判定已無(盤點指令見規則帳本第 2 節)。
- README〈Breaking changes〉與 JSDoc 已載明行為改變(含 `wsemi` 1.9.86 帶來之任務紀錄、掛載點型連結、硬連結之改變)。
- 測試:`npm test`(5 檔 338 案:`unit-opt` 244、`unit-syncCurrent` 78、`unit-srLog` 14、`unit-once` 1、`unit-timer` 1);`unit-syncCurrent` 有 2 案須 `wsemi` 1.9.128 起,較舊者為 pending;`unit-syncCurrent` 有 3 案、`unit-opt` 有 1 案只於 Windows 執行(資料流、磁碟機代號、標記寫不入),非 Windows 為 pending。
  - 2026-12-26(以 `wsemi` 1.9.128 之編譯複本代換後實跑):5 檔 338 案皆通過、無 pending,含上列須 1.9.128 之 2 案;`unit-opt`〈資料夾建不起來〉之 4 案(位置被檔案占用)期望改為 `code` `ENOTDIR`,於較舊之 `wsemi` 為紅。`src` 未因此改動。
  - 2026-12-25(`w-data-scheduler` 1.0.105、`wsemi` 1.9.126;R-DW-06):只跑受影響之 3 檔(未跑全套),`unit-syncCurrent` 76(另 2 pending)、`unit-opt` 244、`unit-srLog` 14 皆通過;狀態讀不到之 8 案對加入前之 `src` 7 紅,其餘 1 案為對照;主鍵過長之 2 案對未設例外之 `src` 皆紅;手寫變異 15 項皆轉紅。待 `wsemi` 1.9.128 啟用之 2 案:強制啟用時於現裝版皆紅,以替身模擬該版之規定時皆綠,尚未以該版實跑。發布前須跑一次全套。
  - 2026-12-24:`unit-timer` 改為逐輪收集事件、移除完全無差異之輪後比對 8 輪,階段切換與觸發錯開半個間隔;`unit-syncCurrent` 之「比對拋錯且 console 拋錯」案不再斷言 `msgCancel` 之文字。兩檔對 `w-data-scheduler` 1.0.104 與晚於 1.0.104 之版本皆全綠,與發布先後無關。
  - 測試期望已與 `w-data-scheduler` 新版(晚於 1.0.104)核對:該版之 `error` 事件多帶原錯誤之 `code`;`unit-srLog` 以完整相等比對之錯誤皆無代碼,期望值照舊不含 `code`,兩版皆全綠。
- 已知限制:
  - 主鍵值不合者不另列本輪結果之 `failed`(仍在 `success`,只不搬移並計入 `warn`);是否改列 `failed` 待裁示。
  - `fdDwCurrent` 為目錄連結時,全部成功之輪之完全同步不刪除已移除項之檔(本輪前即如此)。
  - 全部成功之輪若 `fdDwCurrent` 本身之狀態恰讀不到,現裝之 `wsemi` 1.9.126 整份複製而不刪已移除項之檔,且不報錯;1.9.128 起改為該輪記 `error` 而 `fdDwCurrent` 不變(補做之時點見第 2 節已知限制),釘住此行為之 2 案於升級後自動啟用,升級前為 pending。
  - `wsemi` 1.9.86 起,任務紀錄檔損毀時各項每輪列 `failed`,須由使用端移除該檔;任務紀錄檔之位置為資料夾等而不可用時本輪於開始階段中止,`end` 結果之 `msgCancel` 為空(排程器行為)。

## 5. 選項讀取、資料夾關係與建夾(R-OPT-01～03)

- 2026-12-22 完成(bd1057),晚於 1.1.72;`wsemi` ^1.9.121、`w-data-scheduler` ^1.0.103。
- 實作:`src/WDwdataBuilder.mjs` 之選項讀取段(`getOptReader`)、資料夾關係檢測、`prepFolder`;測試 `test/unit-opt.test.mjs`。
- README〈Breaking changes〉與 JSDoc 已載明行為改變。
- 已知限制:
  - 五個資料夾之重疊只於建構當下依實際位置判定(wsemi `fsIsPathOverlap`),之後連結被改指向他處者不在其內(規則帳本 R-OPT-02)。
  - 建夾中途失敗時,已建立之資料夾不回收。
  - `fdTagRemove` 由排程器建立;`w-data-scheduler` 1.0.103 不檢查其結果(1.0.104 起於建構時拒絕)。
  - 晚於 1.0.104 之 `w-data-scheduler`:同一行程內使用同一組任務紀錄資料夾之後到一輪取消而不呼叫任何使用端函數;使用端函數永不完成者其後各輪皆取消;不同行程不偵測(README〈Breaking changes〉已載)。
