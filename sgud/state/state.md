# w-dwdata-builder 狀態(現況)

> 只記現況,不寫過程(過程見經驗)。規則見 `sgud/rule/rulebook.md`。

## 1. wsemi 列舉函數之用法(R-WS-01、R-WS-02)

- 依賴:`wsemi` ^1.9.138、`w-data-scheduler` ^1.0.110、`w-package-tools` ^1.1.51(devDependencies)。
- 站點全集(皆為 `fsTreeFolder(<夾>, { levelLimit: 1 })`,只列第 1 層):`src/readDataItems.mjs`(`src` 唯一之列舉呼叫)、`g_timer.mjs`(自給 `funGetCurrent` 之範例)、`test/unit-once.test.mjs`、`test/unit-srLog.test.mjs`、`test/unit-timer.test.mjs`、`test/unit-readDataItems.test.mjs`。README 與 `g.mjs` 之範例不給 `funGetCurrent`,已無列舉呼叫。

## 2. 只讓處理成功之項進 `fdDwCurrent`(R-DW-01～03)

- 2026-11-28 完成,已提交(`f13f8ba`);依賴 `w-data-scheduler` 之現行版本見第 3 節。
- 實作:`src/WDwdataBuilder.mjs` 之 `funBeforeEndNec`(依本輪結果)、`moveItems`(逐項)、`getFpItem`(主鍵值對檔名,現行判定見第 7 節);比對數取自本輪結果之 `compare`(`w-data-scheduler` 1.0.108 起)。
- 逐項搬移之複製以 `wsemi` `fsCopyFileSafe` 先寫暫存檔再改名就位(晚於 1.1.76):失敗時該項維持前次內容;目標為連結、於 Windows 被其他程式開著(重試後)、唯讀且另有硬連結者為複製失敗(帳本第 2 節〈改名就位之界限〉)。
- 逐項搬移時數據檔之狀態讀不到者(R-DW-06;1.1.75 起):為該項失敗(固定訊息與 `code`),不計入找不到數據檔之 `num`,`fdDwCurrent` 內該項維持前次(補做之時點見下列已知限制);主鍵過長而使 `<主鍵值>.json` 之名稱或路徑超過檔案系統上限者為例外,屬找不到數據檔。實作為 `moveItems` 內之 `isItemFile`(`wsemi` `fsGetEntryKind`);README〈Breaking changes〉與 JSDoc 已載明。
- README〈Breaking changes〉與 JSDoc 已載明行為改變;不設相容選項。
- 測試:現行案數見第 4 節。
- 使用端(唯讀實跑):部分使用端套件之測試斷言舊事件序列,係升 `w-data-scheduler` 1.0.77 所致;以本庫改動前與改動後分別實跑,紅案相同。
- 已知限制:
  - 有失敗或未處理項之輪,未按 `<主鍵值>.json` 存放之數據(整批單檔、主鍵值不能作為單一檔名、子資料夾)不更新 `fdDwCurrent`;前次數據由 `fdDwCurrent` 讀回者下輪全部重新處理(至少一次語意,不遺失)。
  - 逐項搬移或完全同步失敗而未進 `fdDwCurrent` 之項(使用端函數已成功):前次數據由 `fdDwCurrent` 讀回者下一輪補做;由他處提供者比對不出差異,至該項再有變更並處理成功之輪,或下一次有差異且全部成功之輪(完全同步)才補回(帳本第 2 節〈補做之前提〉)。
  - 僅大小寫不同之兩主鍵,較後者不呼叫使用端函數而列 `failed`(R-DW-07);但其數據檔若由 `funDownload` 寫出,於檔名不分大小寫之檔案系統上已覆寫較前者之檔,建構器無從補救(README 已載明不要寫出)。
  - 行程於逐項複製中途被終止者可能於 `fdDwCurrent` 留下 `.tmp` 檔,至下一次完全同步才移除。

## 3. 紀錄函數與監聽函數之錯誤隔離(R-DW-04)

- 2026-11-29 完成,已提交(`7ed264e`,版本 1.1.48);依賴 `w-data-scheduler` ^1.0.79。
- 實作:`src/WDwdataBuilder.mjs` 之 `callSrLog`、`warnSrLogFail`、`srLogSdr`、`logListenerError`、`reportListenerError`、`emitWarn`。
- 監聽函數同步拋錯與回傳之原生 Promise 被 reject 皆由 `wsemi` `evEmit` 攔截;`listener-error` 於原錯誤有字串代碼時另帶 `code`(晚於 1.1.76)、有整數 `httpStatus` 時另帶 `httpStatus`(晚於 1.1.78),皆與排程器發出者相同;`srLog` 之方法每筆紀錄只取一次。
- README〈Breaking changes〉與 JSDoc 已載明行為改變(含排程器之憑證遮罩、壞刪除標記之處理、`wsemi` 1.9.85 之資料夾限制)。
- 測試:現行案數見第 4 節。
- 已知限制:
  - `fdDwAttime` 含連結者,或 `fdDwAttime` 與 `fdDwCurrent` 經連結實際相同或互相包含者(建構當下即重疊者於建構時即拒,第 5 節),全部成功之輪之完全同步被 `wsemi` 拒收,記 `proc-callfun-beforeEnd` 之 `error`。

## 4. 檔名、路徑判定與結果轉錯改用 `wsemi`(R-DW-05)

- 2026-11-29 完成,版本 1.1.72 已含。
- 實作:`src/WDwdataBuilder.mjs` 之 `getFpItem`(`isIdName` 或 `isRemovable`,加 `isPathInside`)、`moveItems`(`chkFsResult`、固定訊息、來源與目標皆判);本庫自寫之名稱、路徑判定已無(盤點指令見規則帳本第 2 節)。
- README〈Breaking changes〉與 JSDoc 已載明行為改變(含 `wsemi` 1.9.86 帶來之任務紀錄、掛載點型連結、硬連結之改變)。
- 測試:`npm test`(10 檔 500 案:`unit-opt` 295、`unit-syncCurrent` 121、`unit-readDataItems` 25、`unit-srLog` 14、`unit-paths` 13、`unit-example` 13、`unit-cwd` 10、`unit-idName` 7、`unit-once` 1、`unit-timer` 1)。目標為真的檔案連結之 1 案須可建立檔案連結之環境,無此權限之 Windows 為 pending,該行為另有以替身模擬之案;檔名規則、資料流、磁碟機代號、不能建立之資料夾名稱等 Windows 專屬之案於非 Windows 為 pending。
  - `unit-opt`〈資料夾建不起來〉之 4 案(位置被檔案占用)期望 `code` `ENOTDIR`,於低於 1.9.128 之 `wsemi` 為紅。
  - 2026-12-24:`unit-timer` 改為逐輪收集事件、移除完全無差異之輪後比對 8 輪,階段切換與觸發錯開半個間隔;`unit-syncCurrent` 之「比對拋錯且 console 拋錯」案不再斷言 `msgCancel` 之文字。兩檔對 `w-data-scheduler` 1.0.104 與晚於 1.0.104 之版本皆全綠,與發布先後無關。
  - 測試期望已與 `w-data-scheduler` 新版(晚於 1.0.104)核對:該版之 `error` 事件多帶原錯誤之 `code`;`unit-srLog` 以完整相等比對之錯誤皆無代碼,期望值照舊不含 `code`,兩版皆全綠。
- 已知限制:
  - 全部成功之輪若 `fdDwCurrent` 本身之狀態恰讀不到,低於 1.9.128 之 `wsemi` 整份複製而不刪已移除項之檔,且不報錯;1.9.128 起(現行 ^1.9.129)為該輪記 `error` 而 `fdDwCurrent` 不變(補做之時點見第 2 節已知限制),由 2 案釘住。
  - `wsemi` 1.9.86 起,任務紀錄檔損毀時各項每輪列 `failed`,須由使用端移除該檔;任務紀錄檔之位置為資料夾等而不可用者,建構時即 reject(`invalid fdTaskCpActualSrc: can not be created or used as a folder`,排程器行為;2026-12-28 實跑)。

## 5. 選項讀取、資料夾關係與建夾(R-OPT-01～04)

- 2026-12-22 完成,晚於 1.1.72;`fdDwAttime`、`fdDwCurrent` 本身為連結或種類判不出者於建構時拒絕,1.1.79 起;連結檢查依作業系統實際所到之處、五個資料夾於呼叫當下定案為絕對路徑、Windows 上不能建立之名稱於入口拒絕,晚於 1.1.79。
- 實作:`src/WDwdataBuilder.mjs` 之選項讀取段(`getOptReader`、`rdFd`)、資料夾關係檢測、`prepFolder`,`src/chkFolderLink.mjs`(連結檢查);轉絕對路徑用 wsemi `fsGetAbsPath`,連結檢查所看之項目用 `fsGetEntryKind` 之 `useSelfPath`(wsemi 1.9.136 起);測試 `test/unit-opt.test.mjs`、`test/unit-paths.test.mjs`、`test/unit-cwd.test.mjs`。
- README〈Breaking changes〉與 JSDoc 已載明行為改變。
- 已知限制:
  - 五個資料夾之重疊只於建構當下依實際位置判定(wsemi `fsIsPathOverlap`),之後連結被改指向他處者不在其內(規則帳本 R-OPT-02);`fdDwAttime`、`fdDwCurrent` 本身是否為連結亦同,建構後才換成連結者不在其內。
  - 建夾中途失敗時,已建立之資料夾不回收(名稱不能建立者已於入口拒絕,不屬此類)。
  - `fdTagRemove` 由排程器建立,建立不成於建構時拒絕(排程器行為)。
  - 晚於 1.0.104 之 `w-data-scheduler`:同一行程內使用同一組任務紀錄資料夾之後到一輪取消而不呼叫任何使用端函數;使用端函數永不完成者其後各輪皆取消;不同行程不偵測(README〈Breaking changes〉已載)。

## 6. 公開之範例(R-EX-01)

- README〈Example〉與〈用法〉、JSDoc `@example`、`g.mjs` 皆於 `funDownload` 內先清空 `fdDwAttime`、不給 `funGetCurrent`,建構被拒時不接續使用回傳物件;由 `test/unit-example.test.mjs` 取原文以子行程執行,再以同一組選項多跑一輪確認判為無差異。`g_timer.mjs` 保留自給 `funGetCurrent` 之寫法。
- 已知缺口:`g_timer.mjs`(長時間示範)未入自動測試。

## 7. 主鍵值、僅大小寫不同與預設讀取(R-DW-07、R-DW-08;晚於 1.1.78)

- 實作:`src/isIdName.mjs`、`src/genIsCaseDup.mjs`、`src/readDataItems.mjs`(皆供深層匯入,主進入點不匯出);接線於 `src/WDwdataBuilder.mjs` 之 `funDownloadNec`、`chkId`、`isRemovable`、`funGetCurrentDef`。
- 新增或變更之項主鍵值不能作檔名,或與清單內較前之項僅大小寫不同者:不呼叫使用端函數,列 `failed`;刪除項不受限;內容未變而主鍵值不合者不列失敗,該輪不完全同步。
- 未給 `funGetCurrent` 者以 `fdDwCurrent` 之數據檔為前次數據;無效之檔視為沒有該項並發 1 筆 `warn`,讀取失敗或含連結者取消該輪。
- 測試:`unit-idName`、`unit-readDataItems`、`unit-syncCurrent`、`unit-opt`、`unit-example`。
- 已知限制:
  - 本輪結果 `failed` 之 `msg` 為排程器之固定文字;主鍵值不合之固定訊息在 `error` 事件與 `srLog.error`。
  - `<主鍵值>.json` 之長度以字元計(255);以位元組計長度之檔案系統上,多位元組文字之長主鍵值仍可能寫不出,該項由 `funDownload` 或逐項搬移回報。
  - 逐字元轉小寫之比對把少數於 NTFS 為兩檔者(如 `ß` 與 `ẞ`)也列為僅大小寫不同,屬多拒絕。
  - 與較前之項僅大小寫不同而內容未變者,較前者為新增時當輪不列 `failed`,全部成功後其數據檔不保留,次輪起每輪列 `failed`;文件已寫明,不另改同步方式(R-DW-07 ⑤)。
  - 清單長期含主鍵值不合之未變項目時,每輪皆逐項搬移,`fdDwCurrent` 內清單以外之多出檔案不清理。

## 8. 最近一輪(2027-01-02,晚於 1.1.80)

- 內容:自寫函數改用 wsemi(1.9.138)之共用函數,外部行為不變:`fsGetAbsPath`(R-OPT-04;移除 `src/toAbsPath.mjs`)、`fsGetEntryKind` 之 `useSelfPath`(R-OPT-03)與 `tooLongAsNone`(R-DW-06)、`foldFileName`(R-DW-07)、`pm2resolve`(R-DW-04)。
- 新舊對拍:入口層、呼叫當下讀不到工作目錄 35 格、`srLog` 27 格、種類判定 137 格、全部碼位之逐字元轉小寫皆無差異;另於既有之資料夾核對實際位置得 `ENAMETOOLONG` 者由視為找不到數據檔改為讀不到(注入故障才造得出,合於 R-DW-06)。
- 驗證:全套 499 passing、1 pending(目標為真的檔案連結之案)、0 failing;機械變異 37 項全數被殺;eslint 0。未做全套連跑 5 次與另一工作目錄。
- 已裁示(2026-12-31):刪除項之檔名判定維持較寬,使舊版已收之項仍可刪除(R-DW-07)。
