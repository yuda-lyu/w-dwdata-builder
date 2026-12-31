import each from 'lodash-es/each.js'
import isestr from 'wsemi/src/isestr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import fsTreeFolder from 'wsemi/src/fsTreeFolder.mjs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'


//listEntries, 列舉資料夾fd第1層之項目(fsTreeFolder之格式), 列舉不了者以固定訊息拋錯, 不得當成空資料夾
let listEntries = (fd, name) => {
    let vfps = []
    try {
        vfps = fsTreeFolder(fd, { levelLimit: 1 })
    }
    catch (err) {
        chkFsResult({ error: err }, `failed to list ${name}`)
    }
    return vfps
}


/**
 * 讀取資料夾第1層之數據檔<主鍵值>.json
 *
 * 只取名稱以.json結尾之一般檔案，檔首標記去除一個；其他檔案(如暫存檔)與子資料夾不讀取。讀得到而內容無效者視為沒有該項並計數：內容不是JSON、不是一般物件、主鍵值不是非空字串或有限數字、主鍵值與檔名不符(主鍵值不轉型，大小寫須相同)
 *
 * 「讀不到」與「沒有該項」分開：資料夾列舉不了，或任一檔案因占用、無權限等讀取失敗，皆拋錯，呼叫端不得把它當成沒有前次數據
 *
 * WDwdataBuilder未給funGetCurrent時以本函數讀取fdDwCurrent；使用端可由w-dwdata-builder/src/readDataItems.mjs匯入使用
 *
 * @param {String} fd 輸入資料夾字串
 * @param {String} name 輸入錯誤訊息所用之資料夾名稱字串，訊息不帶路徑
 * @param {String} keyId 輸入主鍵欄位名稱字串
 * @returns {Object} 回傳物件{ items, others, numInvalid }：items為各數據檔之內容陣列，others為第1層內未列入items之項目陣列(子資料夾、名稱不以.json結尾者與內容無效之數據檔，各元素為wsemi之fsTreeFolder所列者)，numInvalid為內容無效之數據檔數
 * @throws {Error} 列舉失敗為'failed to list <name>'，讀取失敗為'failed to read <name>'，系統錯誤碼皆設於code；第1層有連結(含指向資料夾之junction)為'invalid <name>: must not contain a symbolic link or junction'
 * @example
 *
 * import readDataItems from 'w-dwdata-builder/src/readDataItems.mjs'
 *
 * let { items, others, numInvalid } = readDataItems('./_dwCurrent', 'fdDwCurrent', 'id')
 *
 */
let readDataItems = (fd, name, keyId) => {

    //msgRead
    let msgRead = `failed to read ${name}`

    //items, others, numInvalid
    let items = []
    let others = []
    let numInvalid = 0
    each(listEntries(fd, name), (v) => {

        //kind
        let kind = chkFsResult(fsGetEntryKind(v.path), msgRead)

        //check, 完全同步(fsSyncFolder)遇目標內之連結即整體失敗而不更新, 不先拒者每輪重複處理全部差異
        if (kind === 'link') {
            throw new Error(`invalid ${name}: must not contain a symbolic link or junction`)
        }

        //check, 非數據檔
        if (kind !== 'file' || !v.name.endsWith('.json')) {
            others.push(v)
            return
        }

        //item, 內容不是JSON者為null
        let r = fsReadJson(v.path)
        let item = r.state === 'corrupt' ? null : chkFsResult(r, msgRead)

        //check, 內容無效
        let id = isobj(item) ? item[keyId] : null
        if (!(isestr(id) || Number.isFinite(id)) || `${id}.json` !== v.name) {
            numInvalid++
            others.push(v)
            return
        }

        items.push(item)

    })

    return { items, others, numInvalid }
}


export default readDataItems
