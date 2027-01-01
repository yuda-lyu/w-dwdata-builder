import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import size from 'lodash-es/size.js'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsSyncFolder from 'wsemi/src/fsSyncFolder.mjs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import fsCopyFileSafe from 'wsemi/src/fsCopyFileSafe.mjs'
import fsDeleteFile from 'wsemi/src/fsDeleteFile.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import fsIsPathOverlap from 'wsemi/src/fsIsPathOverlap.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'
import WDataScheduler from 'w-data-scheduler/src/WDataScheduler.mjs'
import readDataItems from './readDataItems.mjs'
import isIdName from './isIdName.mjs'
import genIsCaseDup from './genIsCaseDup.mjs'
import toAbsPath from './toAbsPath.mjs'
import chkFolderLink from './chkFolderLink.mjs'


/**
 * 基於檔案之下載數據變更驅動任務建構器
 *
 * 外部調用僅須提供下載數據，並須放置於fdDwAttime，前次數據程序會於結束前自動備份，並放置於fdDwCurrent，未給funGetCurrent時由該處讀回
 *
 * funAdd、funModify、funRemove逐項呼叫，任一項失敗(拋錯或reject)僅該項失敗，其餘項照常處理。結束前依本輪結果(即funBeforeEnd所接收者)更新fdDwCurrent，只讓處理成功之項進入，使處理失敗與未處理之項下輪仍比對出差異而重試：
 * (1) 本輪取消(msgCancel有值，例如funAfterStart、funDownload、funGetCurrent或比對拋錯、無數據、無差異)時不同步；
 * (2) 比對出之項全部處理成功(且下載清單之主鍵值皆可作為檔名，見下方)時，將fdDwAttime完全同步至fdDwCurrent；fdDwAttime須只含本輪之項，由funDownload於寫入前自行清空(如下例之fsCleanFolder)，本套件不清空：留有前次檔案者，已移除之項會隨整夾同步回到fdDwCurrent，其後每輪重複判為刪除，再次出現時判為無差異而不重建；
 * (3) 有處理失敗或未處理之項時，僅逐項搬移處理成功之項：新增與變更項以fdDwAttime/<主鍵值>.json覆蓋fdDwCurrent內同名檔，刪除項移除fdDwCurrent/<主鍵值>.json，其餘檔案維持前次內容。
 * 故各項數據須各自存為第1層之<主鍵值>.json且該檔僅含該項。(3)之逐項搬移中，處理成功而找不到數據檔之項不搬移，下輪依funGetCurrent比對結果再處理，並發出1筆warn事件move-data-to-current(欄位num為項數)；(2)之完全同步以整夾為準，不逐項核對數據檔，亦不發出此事件，缺數據檔之項於fdDwCurrent之前次檔案隨同步移除，故funDownload回傳之項須皆已寫入數據檔，寫不成者應拋錯。
 *
 * 主鍵值須能作為單一檔名與資料夾名：<主鍵值>與<主鍵值>.json皆合於wsemi之isFileName(各平台皆用Windows之規則：不帶路徑分隔字元(「/」與「\」)、冒號、< > " | ? *與控制字元，結尾不為點或空白，不為.與..，不為Windows之保留裝置名如nul、con)，且<主鍵值>.json不超過255字元；同一份下載清單內之主鍵值亦不得僅大小寫不同。不合者須由使用端先編碼，或於funDownload略過；未先處理者：
 * (1) 新增與變更項不呼叫funAdd與funModify而列於failed，error事件之msg為固定訊息invalid primary key value: must be a single file or folder name，其餘項照常；
 * (2) 僅大小寫不同者以清單較前之項為準，只有較後者依(1)處置；惟不分大小寫之檔案系統上兩者之數據檔為同一檔，故funDownload不得寫出較後者之檔，否則較前之項以其內容進入fdDwCurrent。較後者為前次已有而內容未變、較前者為新增時，當輪較後者依(4)不列failed，但全部處理成功而完全同步後其數據檔不保留，次輪起比對為新增而每輪依(1)列failed；
 * (3) 刪除項不受此限，照常呼叫funRemove，使舊版已收之項仍可刪除；惟<主鍵值>.json不能作為單一檔名者，不讀寫刪任何以其組出之路徑，屬上述找不到數據檔者；
 * (4) 內容未變之項不列failed；清單有不能作為檔名之主鍵值者(只與他項僅大小寫不同者不計)，該輪不做完全同步而一律逐項搬移，該項於fdDwCurrent之既有檔因此保留，清單以外多出之檔亦不移除。
 * 兩項判定可由w-dwdata-builder/src/isIdName.mjs與w-dwdata-builder/src/genIsCaseDup.mjs匯入使用。
 *
 * 未給funGetCurrent者，以fdDwCurrent第1層之<主鍵值>.json為前次數據，其他檔案與子資料夾不讀取。讀得到而內容無效者(不是JSON、不是一般物件、主鍵值不是非空字串或有限數字、主鍵值與檔名不符)視為沒有該項，本輪下載有該項時以新增重新處理，並發出1筆warn事件read-data-from-current(欄位num為檔數)。讀取失敗(訊息failed to read fdDwCurrent或failed to list fdDwCurrent，系統錯誤碼於code)或第1層有連結(invalid fdDwCurrent: must not contain a symbolic link or junction)時本輪取消，不當成沒有前次數據。前次數據存於他處(如使用端資料庫)，或對無效之檔另有處置者，須自給funGetCurrent。
 *
 * 逐項覆蓋與完全同步皆先寫fdDwCurrent內之暫存檔(名稱以.tmp結尾)再改名就位，不留寫到一半之數據檔；fdDwCurrent內該項之數據檔為連結者不經連結寫入其指向，該項屬複製失敗；被其他程式開著者(Windows)重試後仍不能改名亦同。行程中途被終止時可能留下暫存檔，於下一次有差異且全部處理成功之輪(完全同步)移除，故自給之funGetCurrent須只讀.json檔。以改名就位者為新檔，不沿用被取代之檔之權限、擁有者、建立時間等屬性。
 * 檔案複製或刪除失敗時其餘項照常搬移，之後於結束前階段記錄error事件(訊息為failed to delete data file from fdDwCurrent或failed to copy data file to fdDwCurrent)，且不呼叫funBeforeEnd。未能更新之項於fdDwCurrent維持前次內容：前次數據由fdDwCurrent讀回者，下輪再比對出同一差異而處理；由他處(如使用端資料庫)提供者因使用端函數已成功而比對不出差異，至該項再有變更並處理成功之輪，或下一次有差異且全部處理成功之輪((2)之完全同步)才補回。逐項搬移時數據檔之狀態讀不到者(如無權限、被占用)同此，不視為找不到數據檔而不計入num；例外：主鍵值過長而使<主鍵值>.json之名稱或路徑超過檔案系統上限者，不可能有數據檔，屬找不到數據檔而計入num
 *
 * 選項以wsemi之getOptReader讀取(只讀opt之自有屬性)：opt未給或為null視為全部未給，給了而非一般物件即reject。keyId、五個資料夾、timeToleranceRemove、funAfterStart與funBeforeEnd未給(undefined、null)取預設，給了而無效即reject(訊息invalid opt.<鍵名>: must be …)；funDownload、funAdd、funModify與funRemove為必須；funGetCurrent可不給，給了而非函數仍reject。
 * 五個資料夾(fdTagRemove、fdDwAttime、fdDwCurrent、fdTaskCpActualSrc、fdTaskCpSrc)須非空白字串，於Windows其各層名稱亦須能建立(不含< > : " | ? *與控制字元，結尾不為點或空白，不為保留裝置名如con)，否則reject(訊息invalid opt.<鍵名>: must not contain …)；相對路徑於呼叫當下依工作目錄定案，其後改變工作目錄不影響各階段。任兩個資料夾不得相同或互相包含，否則reject(invalid working folders: they must not be the same or contain one another)；依實際位置判定(wsemi之fsIsPathOverlap：跟進目錄連結、8.3短名與長路徑前綴，尚不存在者以最長之既存上層推算，Windows不分大小寫)，任一資料夾之實際位置無從判定(懸空連結、無權限等)亦reject(invalid working folders: they must be paths whose real location can be read)。fdDwAttime與fdDwCurrent本身不得為連結(含junction)，否則reject(invalid <鍵名>: must not be a symbolic link or junction)，因完全同步遇來源為連結即失敗，遇目標為連結則不移除已刪除項之檔，兩者皆使同一差異每輪重複處理；判定對象為作業系統依該路徑實際到達之項目，路徑以分隔字元結尾者亦同；其上層為連結者，與其餘三個資料夾本身為連結者照收。重疊之檢測只在一次呼叫之內；同一工作目錄有兩個以上之建置者，須各自給不同之五個資料夾，皆用預設時彼此移除對方之任務紀錄與數據檔。
 * 上述檢測全部通過後才建立資料夾；本套件建立之四個資料夾(fdTagRemove以外者)建不起來或不是資料夾時，及fdDwAttime與fdDwCurrent是否為連結無從判定時，reject(invalid <鍵名>: can not be created or used as a folder，系統錯誤碼於code)。
 *
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.keyId='id'] 輸入各筆數據之主鍵字串，須為非空白字串，預設'id'
 * @param {String} [opt.fdTagRemove='./_tagRemove'] 輸入暫存標記為刪除數據資料夾字串，預設'./_tagRemove'
 * @param {String} [opt.fdDwAttime='./_dwAttime'] 輸入儲存下載數據資料夾字串，各項數據存為<主鍵值>.json，預設'./_dwAttime'
 * @param {String} [opt.fdDwCurrent='./_dwCurrent'] 輸入儲存前次數據資料夾字串，僅收處理成功之項(見上方說明)，預設'./_dwCurrent'
 * @param {String} [opt.fdTaskCpActualSrc=`./_taskCpActualSrc`] 輸入任務狀態之來源端完整資料夾字串，預設`./_taskCpActualSrc`
 * @param {String} [opt.fdTaskCpSrc=`./_taskCpSrc`] 輸入任務狀態之來源端資料夾字串，預設`./_taskCpSrc`
 * @param {Object} [opt.srLog=null] 輸入事件紀錄物件，需提供函數info、warn與error，各接收一紀錄物件，供偵測數據變更時紀錄各階段事件，未提供時不進行紀錄，各函數於每筆紀錄取用一次而不於建構時預先取用，其中warn用於本輪有逐項處理失敗項(事件fail-items-stage-main)、成功項找不到數據檔(事件move-data-to-current)與未給funGetCurrent而fdDwCurrent有無效之數據檔(事件read-data-from-current)時之紀錄，紀錄函數同步拋錯或回傳之Promise(含thenable)被reject皆不影響本輪，useShowLog時於console輸出固定訊息srLog.<函數名> failed，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否於偵測過程將錯誤與取消訊息輸出至console布林值，預設true
 * @param {Function} [opt.funDownload=null] 輸入取得下載數據之函數，回傳資料陣列，為必須，預設null
 * @param {Function} [opt.funGetCurrent=null] 輸入取得前次數據之函數，回傳資料陣列，未給時讀取fdDwCurrent之數據檔(見上方說明)，預設null
 * @param {Function} [opt.funAdd=null] 輸入當有新資料時，需要連動處理之函數，須可重複執行，為必須，預設null
 * @param {Function} [opt.funModify=null] 輸入當有資料需更新時，需要連動處理之函數，須可重複執行，為必須，預設null
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，為必須，預設null
 * @param {Function} [opt.funAfterStart=null] 輸入偵測程序剛開始啟動時，需要處理之函數，可為async函數或回傳thenable，皆等待其完成，預設null
 * @param {Function} [opt.funBeforeEnd=null] 輸入偵測程序要結束前，需要處理之函數，可為async函數或回傳thenable，皆等待其完成，接收本輪結果物件{ success: { add, modify, remove }, failed, msgCancel, compare }：success各陣列為處理成功之主鍵值，failed各項為{ id, mode, event, msg }，msgCancel為本輪取消訊息(否則為空字串)，compare為比對所得之筆數{ numRemove, numAdd, numModify, numSame }(本輪未完成比對者為null)；呼叫時fdDwCurrent已依上方說明更新完畢，預設null
 * @param {Number|String} [opt.timeToleranceRemove=0] 輸入刪除任務之防抖時長，單位ms，須為非負安全整數(十進位數字字串照收)，預設0，代表不使用；只延後移除排程器之觸發任務紀錄(fdTaskCpSrc)，不延後刪除本身：偵測到缺漏之當輪即呼叫funRemove，刪除須延後確認者不適用(見w-data-scheduler README之〈何時用 / 不適用〉)
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，同一鍵同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告之出口函數，格式為(msg, { fn, reason, key })=>{}，其中fn為警告來源之標籤'w-dwdata-builder WDwdataBuilder'，僅opt.debug為true時使用，未給則以console.warn輸出，預設null
 * @returns {Object} 回傳事件物件，可呼叫函數on監聽change與end事件，end事件之監聽函數接收本輪結果物件(內容同funBeforeEnd所接收者)。監聽函數同步拋錯或其回傳之原生Promise被reject(如async監聽函數)皆不影響本輪：有監聽error事件時交其處理，否則以srLog.error紀錄事件listener-error(原錯誤有字串代碼者另帶code，有整數httpStatus者另帶httpStatus)，useShowLog時另輸出至console
 * @example
 *
 * import fs from 'fs'
 * import _ from 'lodash-es'
 * import w from 'wsemi'
 * import WDwdataBuilder from './src/WDwdataBuilder.mjs'
 *
 * //fdResult, 額外創建供另產結果之用
 * let fdResult = `./_result`
 * w.fsCleanFolder(fdResult)
 *
 * //fdTagRemove
 * let fdTagRemove = `./_tagRemove`
 * w.fsCleanFolder(fdTagRemove)
 *
 * //fdDwAttime
 * let fdDwAttime = `./_dwAttime`
 * w.fsCleanFolder(fdDwAttime)
 *
 * //fdDwCurrent
 * let fdDwCurrent = `./_dwCurrent`
 * w.fsCleanFolder(fdDwCurrent)
 *
 * //fdTaskCpActualSrc
 * let fdTaskCpActualSrc = `./_taskCpActualSrc`
 * w.fsCleanFolder(fdTaskCpActualSrc)
 *
 * //fdTaskCpSrc
 * let fdTaskCpSrc = `./_taskCpSrc`
 * w.fsCleanFolder(fdTaskCpSrc)
 *
 * //funDownload
 * let funDownload = async() => {
 *
 *     //fsCleanFolder, 每輪寫入前先清空, 使fdDwAttime只含本輪之項
 *     w.fsCleanFolder(fdDwAttime)
 *
 *     //items
 *     let items = [
 *         {
 *             'id': '114115',
 *             'tag': '2025082116374751115',
 *             'number': '115',
 *             'time': '2025-08-21T16:37:47+08:00',
 *             'timeRec': '2025-08-21 16:37:47',
 *             'timeTag': '20250821163747',
 *             'ml': '5.1',
 *         },
 *         {
 *             'id': '114116',
 *             'tag': '2025082214061554116',
 *             'number': '116',
 *             'time': '2025-08-22T14:06:15+08:00',
 *             'timeRec': '2025-08-22 14:06:15',
 *             'timeTag': '20250822140615',
 *             'ml': '5.4',
 *         },
 *     ]
 *
 *     _.each(items, (v) => {
 *
 *         let fp = `${fdDwAttime}/${v.id}.json`
 *
 *         fs.writeFileSync(fp, JSON.stringify(v), 'utf8')
 *
 *     })
 *
 *     return items
 * }
 *
 * //funRemove
 * let funRemove = async(v) => {
 *
 *     let fd = `${fdResult}/${v.id}`
 *
 *     if (w.fsIsFolder(fd)) {
 *         w.fsDeleteFolder(fd)
 *     }
 *
 * }
 *
 * //funAdd
 * let funAdd = async(v) => {
 *
 *     let fd = `${fdResult}/${v.id}`
 *
 *     if (w.fsIsFolder(fd)) {
 *         w.fsCleanFolder(fd)
 *     }
 *
 *     //do somethings
 *
 * }
 *
 * //funModify
 * let funModify = async(v) => {
 *
 *     let fd = `${fdResult}/${v.id}`
 *
 *     if (w.fsIsFolder(fd)) {
 *         w.fsCleanFolder(fd)
 *     }
 *
 *     //do somethings
 *
 * }
 *
 * let opt = {
 *     fdTagRemove,
 *     fdDwAttime,
 *     fdDwCurrent,
 *     fdTaskCpActualSrc,
 *     fdTaskCpSrc,
 *     funDownload,
 *     funRemove,
 *     funAdd,
 *     funModify,
 * }
 * let ev = await WDwdataBuilder(opt) //選項或資料夾無效時reject
 * ev.on('change', (msg) => {
 *     delete msg.type
 *     delete msg.timeRunStart
 *     delete msg.timeRunEnd
 *     delete msg.timeRunSpent
 *     console.log('change', msg)
 * })
 * // change { event: 'start', msg: 'running...' }
 * // change { event: 'proc-callfun-afterStart', msg: 'start...' }
 * // change { event: 'proc-callfun-afterStart', msg: 'done' }
 * // change { event: 'proc-callfun-download', msg: 'start...' }
 * // change { event: 'proc-callfun-download', num: 2, msg: 'done' }
 * // change { event: 'proc-callfun-getCurrent', msg: 'start...' }
 * // change { event: 'proc-callfun-getCurrent', num: 0, msg: 'done' }
 * // change { event: 'proc-compare', msg: 'start...' }
 * // change {
 * //   event: 'proc-compare',
 * //   numRemove: 0,
 * //   numAdd: 2,
 * //   numModify: 0,
 * //   numSame: 0,
 * //   msg: 'done'
 * // }
 * // change { event: 'proc-add-callfun-add', id: '114115', msg: 'start...' }
 * // change { event: 'proc-add-callfun-add', id: '114115', msg: 'done' }
 * // change { event: 'proc-add-callfun-add', id: '114116', msg: 'start...' }
 * // change { event: 'proc-add-callfun-add', id: '114116', msg: 'done' }
 * // change { event: 'proc-callfun-beforeEnd', msg: 'start...' }
 * // change { event: 'proc-callfun-beforeEnd', msg: 'done' }
 * // change { event: 'end', msg: 'done' }
 *
 */
let WDwdataBuilder = async(opt = {}) => {

    //rd, 讀取選項(wsemi getOptReader: 只讀opt之自有屬性, 每鍵只讀一次; opt未給或為null視為全部未給, 非一般物件即拒絕)
    //影響比對口徑、寫入目標、刪除時機與呼叫之函數者以嚴格讀取: 給了而無效即拋錯(本函數回傳之Promise reject), 未給(undefined與null)取預設; 全部檢測通過後才建立任何資料夾
    let rd = getOptReader('w-dwdata-builder WDwdataBuilder', opt)

    //isestrNonBlank
    let isestrNonBlank = (v) => {
        return typeof v === 'string' && v.trim() !== ''
    }

    //keyId, 各筆數據之主鍵字串
    let keyId = rd.strict('keyId', 'id', isestrNonBlank, 'a non-empty string')

    //rdFd, 讀取工作資料夾: 名稱不能建立者(winName, 判定同wsemi之建立資料夾函數)一併拒絕; 檢測後轉為呼叫當下之絕對路徑, 其後各階段(由排程器於等待之後呼叫)只用該值, 不受工作目錄之改變影響
    let rdFd = (key, def) => {
        return toAbsPath(rd.strictPath(key, def, { nonBlank: true, winName: true }))
    }

    //fdTagRemove, 暫存標記為刪除數據資料夾
    let fdTagRemove = rdFd('fdTagRemove', './_tagRemove')

    //fdDwAttime
    let fdDwAttime = rdFd('fdDwAttime', './_dwAttime')

    //fdDwCurrent
    let fdDwCurrent = rdFd('fdDwCurrent', './_dwCurrent')

    //fdTaskCpActualSrc, 儲存完整任務狀態資料夾
    let fdTaskCpActualSrc = rdFd('fdTaskCpActualSrc', './_taskCpActualSrc')

    //fdTaskCpSrc
    let fdTaskCpSrc = rdFd('fdTaskCpSrc', './_taskCpSrc')

    //reqFun, 讀取必須之函數
    let reqFun = (key) => {
        let fun = rd.strict(key, null, isfun, 'a function')
        if (fun === null) {
            throw new Error(`invalid opt.${key}: must be a function`)
        }
        return fun
    }

    //funDownload, funAdd, funModify, funRemove, 必須; funGetCurrentCall, 未給者改讀fdDwCurrent之數據檔(見funGetCurrentDef), 給了而非函數即拒絕
    let funDownload = reqFun('funDownload')
    let funGetCurrentCall = rd.strict('funGetCurrent', null, isfun, 'a function')
    let funAdd = reqFun('funAdd')
    let funModify = reqFun('funModify')
    let funRemove = reqFun('funRemove')

    //funAfterStartCall, funBeforeEndCall, 給了而非函數即拒絕(不得視為未給而靜默不呼叫)
    let funAfterStartCall = rd.strict('funAfterStart', null, isfun, 'a function')
    let funBeforeEndCall = rd.strict('funBeforeEnd', null, isfun, 'a function')

    //timeToleranceRemove, 刪除任務之防抖時長(ms), 0代表不使用; 數字字串照收, 非負整數以外拒絕, 不得靜默變成0(關閉防抖)
    let timeToleranceRemove = rd.strictInt('timeToleranceRemove', 0, { min: 0 }, 'a non-negative integer')

    //useShowLog
    let useShowLog = rd('useShowLog', true, isbol, 'a boolean', 'true')

    //srLog, 各函數(info、warn、error)逐一判斷, 未提供者不紀錄
    let srLog = rd.read('srLog')

    //五個工作資料夾任兩個相同或互相包含即拒絕: 全部成功之輪以fdDwAttime完全同步至fdDwCurrent, 位於其內之待刪標記與任務紀錄會被刪除;
    //依實際位置判定(wsemi之fsIsPathOverlap, 跟進連結; 只比路徑文字者漏判經連結落在其內者), 實際位置無從判定者亦拒絕(不得當成沒有重疊), 固定訊息不帶路徑與原錯誤
    let isOverlap
    try {
        isOverlap = fsIsPathOverlap([fdTagRemove, fdDwAttime, fdDwCurrent, fdTaskCpActualSrc, fdTaskCpSrc])
    }
    catch (err) {
        throw new Error('invalid working folders: they must be paths whose real location can be read')
    }
    if (isOverlap) {
        throw new Error('invalid working folders: they must not be the same or contain one another')
    }

    //fdDwAttime與fdDwCurrent本身為連結者拒絕: 完全同步(fsSyncFolder)遇來源為連結即失敗, 遇目標為連結則不移除已刪除項之檔, 不先拒者每輪重複處理同一差異; 種類判不出者亦拒絕(系統錯誤碼設於code)
    //上層為連結者照收, 其餘三夾不參與同步而不查
    each({ fdDwAttime, fdDwCurrent }, (fd, name) => {
        chkFolderLink(fd, name)
    })

    //prepFolder, 本套件負責建立之資料夾: 已可作為資料夾使用(含指向資料夾之連結)者不動, 否則建立; 建立不成即拒絕(固定訊息不帶路徑, 系統錯誤碼設於code), 否則之後每輪才失敗
    let prepFolder = (fd, name) => {
        if (fsIsFolder(fd, { followLink: true })) {
            return
        }
        try {
            chkFsResult(fsCreateFolder(fd), 'failed to create folder')
        }
        catch (err) {
            let e = new Error(`invalid ${name}: can not be created or used as a folder`)
            if (err.code !== undefined) {
                e.code = err.code
            }
            throw e
        }
    }

    //選項與資料夾關係皆通過後才建立資料夾(fdTagRemove由排程器於啟用刪除防抖時建立)
    prepFolder(fdDwAttime, 'fdDwAttime')
    prepFolder(fdDwCurrent, 'fdDwCurrent')
    prepFolder(fdTaskCpActualSrc, 'fdTaskCpActualSrc')
    prepFolder(fdTaskCpSrc, 'fdTaskCpSrc')

    //ev, 排程器回傳之事件物件
    let ev = null

    //getFpItem, 取得資料夾fd內主鍵值id之數據檔<id>.json路徑; 主鍵值經isUsable判定為不可用或組出之路徑不在fd之內(isPathInside)時回傳空字串, 避免操作到非該項數據檔之路徑
    let getFpItem = (fd, id, isUsable) => {
        let fn = `${id}.json`
        if (!isUsable(id)) {
            return ''
        }
        let fp = `${fd}/${fn}`
        if (!isPathInside(fd, fp)) {
            return ''
        }
        return fp
    }

    //warnSrLogFail, 使用端紀錄函數失效時之提示, 固定訊息不回顯原錯誤; console本身拋錯亦不得外拋(本函數亦於Promise之拒絕處理內呼叫)
    let warnSrLogFail = (level) => {
        if (useShowLog) {
            try {
                console.log(`srLog.${level} failed`)
            }
            catch (err) {}
        }
    }

    //callSrLog, 有提供函數srLog[level]時呼叫之(每筆紀錄只取一次, 判定與呼叫為同一函數; 建構時不預先取用, 使用端可於其後換上), 同步拋錯與回傳之Promise(含thenable)被reject皆接住, 不影響結束前階段亦不成為未處理之rejection; 不等待其完成
    let callSrLog = (level, o) => {
        try {
            let fun = get(srLog, level)
            if (!isfun(fun)) {
                return
            }
            let r = fun.call(srLog, o)
            pm2resolve(() => Promise.resolve(r))().then(({ state }) => { //先轉為Promise, 只有then之物件亦接得到其失敗
                if (state !== 'success') {
                    warnSrLogFail(level)
                }
            })
        }
        catch (err) {
            warnSrLogFail(level)
        }
    }

    //srLogSdr, 交給排程器之紀錄物件, 各紀錄轉交使用端之srLog
    let srLogSdr = {
        info: (o) => {
            callSrLog('info', o)
        },
        warn: (o) => {
            callSrLog('warn', o)
        },
        error: (o) => {
            callSrLog('error', o)
        },
    }

    //logListenerError, 紀錄監聽函數拋出之錯誤(err取自evEmit交給funLog之細節, 為已由wsemi遮憑證之拷貝): console(useShowLog)與srLog.error(錯誤有字串代碼者另帶code, 有整數httpStatus者另帶httpStatus, 皆不轉型, 同w-data-scheduler); 不派發change事件, 免拋錯之監聽函數遞迴
    let logListenerError = (name, err) => {
        if (useShowLog) {
            try {
                console.log(`${name} listener failed`, err)
            }
            catch (errConsole) {}
        }
        let code = get(err, 'code')
        let httpStatus = get(err, 'httpStatus')
        callSrLog('error', {
            event: 'listener-error',
            name,
            ...(isestr(code) ? { code } : {}),
            ...(Number.isInteger(httpStatus) ? { httpStatus } : {}),
            msg: getErrorMessage(err),
        })
    }

    //reportListenerError, evEmit之funLog: 監聽函數同步拋錯或其回傳之原生Promise被reject而未監聽error事件(detail.err), 或error監聽函數本身亦失敗(另有detail.err2)
    let reportListenerError = (label, safe, detail) => {
        logListenerError(get(detail, 'event'), get(detail, 'err'))
        let errOfError = get(detail, 'err2')
        if (errOfError !== undefined) {
            logListenerError('error', errOfError)
        }
    }

    //emitWarn, 發出warn之change事件並呼叫srLog.warn, 監聽函數(同步拋錯與回傳之原生Promise被reject)與紀錄函數之錯誤各自隔離(作法同w-data-scheduler), 不影響彼此與結束前階段
    let emitWarn = (o) => {
        evEmit(ev, 'change', [{ type: 'warn', ...o }], { tag: 'w-dwdata-builder', funLog: reportListenerError })
        callSrLog('warn', o)
    }

    //funGetCurrentDef, 未給funGetCurrent時讀取fdDwCurrent之數據檔; 內容無效者視為沒有該項(本輪下載有該項時以新增重新處理)而發出1筆warn; 讀取失敗或有連結者拋錯, 由排程器取消本輪
    let funGetCurrentDef = async() => {
        let { items, numInvalid } = readDataItems(fdDwCurrent, 'fdDwCurrent', keyId)
        if (numInvalid > 0) {
            emitWarn({ event: 'read-data-from-current', num: numInvalid, msg: 'some data files in fdDwCurrent are not valid, their items are treated as missing' })
        }
        return items
    }

    //idsDup, hasBadName, 本輪下載清單內與較前之項僅大小寫不同之主鍵值, 與是否有主鍵值不能作為檔名或資料夾名者(一次呼叫只執行一輪, 不必重置)
    let idsDup = new Set()
    let hasBadName = false

    //funDownloadNec, 取得下載數據後依序判定各主鍵值, 回傳值原樣交給排程器; 不是陣列者, 與列不是物件、主鍵值無效或讀取即拋錯者, 皆由排程器取消本輪, 於此不處置
    let funDownloadNec = async() => {
        let items = await funDownload()
        let isCaseDup = genIsCaseDup()
        each(isarr(items) ? items : [], (v) => {
            try {
                let id = v[keyId]
                if (!isIdName(id)) {
                    hasBadName = true
                }
                if (isCaseDup(id)) {
                    idsDup.add(id)
                }
            }
            catch (err) {}
        })
        return items
    }

    //chkId, 新增與變更項之主鍵值不能作為檔名或資料夾名, 或與清單內較前之項僅大小寫不同者拋錯(固定訊息不帶主鍵值), 該項列為失敗而不呼叫使用端函數: 使用端多以主鍵值組出檔名, 呼叫後寫不出或覆寫他項, 而數據檔又進不了fdDwCurrent, 每輪重複處理
    let chkId = (v) => {
        if (!isIdName(v[keyId]) || idsDup.has(v[keyId])) {
            throw new Error('invalid primary key value: must be a single file or folder name')
        }
    }

    //funAddNec, funModifyNec; funRemove不經此判定, 使舊版已收之項仍可刪除
    let funAddNec = (v) => {
        chkId(v)
        return funAdd(v)
    }
    let funModifyNec = (v) => {
        chkId(v)
        return funModify(v)
    }

    //isRemovable, 刪除項只須<id>.json可作為單一檔名: 舊版所收而<id>本身不可作檔名者(如結尾為點), 其數據檔仍須移除, 否則每輪重複判為刪除
    let isRemovable = (id) => {
        return isFileName(`${id}.json`, { platform: 'win32', win32Strict: true })
    }

    //moveItems, 僅將處理成功之項搬入fdDwCurrent: 刪除項移除其數據檔, 新增與變更項以fdDwAttime之數據檔覆蓋
    let moveItems = (success) => {

        //numNoFile, 找不到數據檔之項數
        let numNoFile = 0

        //errMove, 第1個搬移錯誤, 單項錯誤不中止其餘項之搬移
        let errMove = null

        //keepError, 結果物件r成功時回傳其success; 失敗時以固定訊息msg轉為Error(系統錯誤碼於code), 只留第1個, 回傳null
        let keepError = (r, msg) => {
            try {
                return chkFsResult(r, msg)
            }
            catch (err) {
                if (errMove === null) {
                    errMove = err
                }
                return null
            }
        }

        //isItemFile, 數據檔fp是否存在; 不存在(含檔案以外之種類, 與主鍵值組不出路徑之空字串)者計入numNoFile; 狀態讀不到(權限、占用等)者不得當成不存在, 以msg記為該項之失敗;
        //例外: 名稱或路徑超過檔案系統上限(ENAMETOOLONG)者不可能有數據檔, 重試亦不會改變, 視為不存在; 主鍵值來自使用端數據, 當成讀不到會使一個主鍵令其後每一輪皆失敗
        let isItemFile = (fp, msg) => {
            let kind = 'none'
            if (fp !== '') {
                let r = fsGetEntryKind(fp)
                if (get(r, 'error.code') !== 'ENAMETOOLONG') {
                    kind = keepError(r, msg)
                }
            }
            if (kind !== null && kind !== 'file') {
                numNoFile++
            }
            return kind === 'file'
        }

        //msgDelete, msgCopy, 刪除項與新增、變更項失敗之固定訊息(不帶路徑)
        let msgDelete = 'failed to delete data file from fdDwCurrent'
        let msgCopy = 'failed to copy data file to fdDwCurrent'

        //remove, 須先刪除再複製
        each(success.remove, (id) => {
            let fp = getFpItem(fdDwCurrent, id, isRemovable)
            if (isItemFile(fp, msgDelete)) {
                keepError(fsDeleteFile(fp), msgDelete)
            }
        })

        //add, modify, 以fsCopyFileSafe先寫同資料夾之暫存檔再改名就位(同fsSyncFolder): 失敗時目標維持前次內容, 目標為連結者拒收而不經連結寫入其指向
        each([...success.add, ...success.modify], (id) => {
            let fpTar = getFpItem(fdDwCurrent, id, isIdName)
            let fpSrc = fpTar === '' ? '' : getFpItem(fdDwAttime, id, isIdName) //來源與目標兩路徑皆須合
            if (isItemFile(fpSrc, msgCopy)) {
                keepError(fsCopyFileSafe(fpSrc, fpTar), msgCopy)
            }
        })

        //check
        if (numNoFile > 0) {
            emitWarn({ event: 'move-data-to-current', num: numNoFile, msg: 'data files of some processed items not found, not moved' })
        }

        //check
        if (errMove !== null) {
            throw errMove
        }

    }

    //funBeforeEndNec, 依排程器交來之本輪結果更新fdDwCurrent
    let funBeforeEndNec = async(res) => {

        //check, 本輪取消(階段層級錯誤、無數據、無差異等)時不同步, fdDwCurrent維持前次內容
        if (get(res, 'msgCancel') !== '') {
            return
        }

        //success, compare(比對所得之筆數, 未完成比對者為null)
        let { success, compare } = res

        //check, 比對出之項全部處理成功時, 將fdDwAttime完全同步至fdDwCurrent; 清單有主鍵值不能作檔名者(內容未變, 否則已列失敗)不完全同步, 免移除其於fdDwCurrent之既有檔而使下輪判為新增; 筆數只取自排程器之本輪結果, 不取自事件或紀錄(其監聽函數可被使用端移除, 其內容可被改動)
        let numDone = size(success.add) + size(success.modify) + size(success.remove)
        if (!hasBadName && compare !== null && numDone === compare.numRemove + compare.numAdd + compare.numModify) {
            await fsSyncFolder(fdDwAttime, fdDwCurrent)
            return
        }

        //有處理失敗或未處理之項(或清單有主鍵值不能作檔名者), 僅搬移成功項, 其餘維持前次內容, 使下輪比對仍有差異而重試
        moveItems(success)

    }

    let funAfterStart = async() => {

        if (isfun(funAfterStartCall)) {
            await funAfterStartCall()
        }

        //無funAfterStartNec

    }

    let funBeforeEnd = async(res) => {

        await funBeforeEndNec(res)

        if (isfun(funBeforeEndCall)) {
            await funBeforeEndCall(res)
        }

    }

    let optSdr = {
        keyId,
        fdTagRemove,
        fdTaskCpActualSrc,
        fdTaskCpSrc,
        srLog: srLogSdr,
        useShowLog,
        funGetNew: funDownloadNec,
        funGetCurrent: funGetCurrentCall === null ? funGetCurrentDef : funGetCurrentCall,
        funAdd: funAddNec,
        funModify: funModifyNec,
        funRemove,
        funAfterStart,
        funBeforeEnd,
        timeToleranceRemove,
        eventNameProcCallfunGetNew: 'proc-callfun-download',
        eventNameProcCompare: 'proc-compare',
    }
    ev = await WDataScheduler(optSdr)

    return ev
}


export default WDwdataBuilder
