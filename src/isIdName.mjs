import isFileName from 'wsemi/src/isFileName.mjs'


/**
 * 判定主鍵值可否作為單一檔名與資料夾名
 *
 * `<主鍵值>`與`<主鍵值>.json`皆須為單一檔名，且`<主鍵值>.json`不超過255字元；各平台皆用Windows之規則(wsemi之isFileName)，使同一份數據於各平台之結果相同。故不含路徑分隔字元、冒號、< > " | ? *與控制字元，尾端不為點或空白，不為'.'與'..'，亦非Windows之保留裝置名(如CON、nul.txt)
 *
 * 只比字元數：檔案系統以位元組計名稱上限者(如Linux之255位元組)，含非ASCII字元之主鍵值通過本判定後仍可能寫不出檔案
 *
 * WDwdataBuilder以本函數判定新增與變更項，不合者不呼叫funAdd與funModify；下載端須先以同一判準略過或編碼主鍵值者，可由w-dwdata-builder/src/isIdName.mjs匯入使用
 *
 * @param {String|Number} id 輸入主鍵值
 * @returns {Boolean} 回傳可否作為單一檔名與資料夾名布林值，字串與數字以外者為false
 * @example
 *
 * import isIdName from 'w-dwdata-builder/src/isIdName.mjs'
 *
 * console.log(isIdName('114115'))
 * // => true
 *
 * console.log(isIdName('a/b'))
 * // => false
 *
 * console.log(isIdName('a.'))
 * // => false
 *
 */
let isIdName = (id) => {

    //opt, 各平台皆用Windows之規則並拒保留裝置名
    let opt = { platform: 'win32', win32Strict: true }

    //check, 不先判定者, 陣列與物件於組成檔名時被轉為文字
    if (!isFileName(id, opt)) {
        return false
    }

    //fn, 數據檔之檔名
    let fn = `${id}.json`

    return fn.length <= 255 && isFileName(fn, opt)
}


export default isIdName
