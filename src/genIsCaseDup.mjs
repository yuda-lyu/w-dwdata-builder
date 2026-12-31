
//fold, 逐字元轉小寫; 轉小寫後長度改變之字元(如U+0130)保留原字元
//  不以整串轉小寫: 希臘字母Σ於字尾會轉為ς, 使僅大小寫不同之名稱得到不同結果
let fold = (name) => {
    let cs = Array.from(name, (c) => {
        let u = c.toLowerCase()
        return u.length === c.length ? u : c
    })
    return cs.join('')
}


/**
 * 產生判定函數，依序傳入一份清單之各名稱，判定是否與較前之另一名稱僅大小寫不同
 *
 * 用於不分大小寫之檔案系統(如Windows)：僅大小寫不同之兩名稱為同一個檔案，後寫者會覆寫先寫者
 *
 * 以逐字元轉小寫後之文字比對，不依各檔案系統之對照表，故會多拒絕某些檔案系統實際分得開之名稱(如ß與ẞ、k與U+212A)
 *
 * WDwdataBuilder以本函數判定本輪下載清單之主鍵值，僅大小寫不同者以較前之項為準；下載端須先以同一判準略過者，可由w-dwdata-builder/src/genIsCaseDup.mjs匯入使用
 *
 * @returns {Function} 回傳判定函數，輸入名稱(字串，數字以其文字比對)，回傳布林值：與較前之另一名稱僅大小寫不同者為true，首次出現或與最先出現者完全相同者為false。每份清單須各產生一個
 * @example
 *
 * import genIsCaseDup from 'w-dwdata-builder/src/genIsCaseDup.mjs'
 *
 * let isCaseDup = genIsCaseDup()
 *
 * console.log(isCaseDup('Key'))
 * // => false
 *
 * console.log(isCaseDup('KEY'))
 * // => true
 *
 * console.log(isCaseDup('Key'))
 * // => false
 *
 */
let genIsCaseDup = () => {

    //kpName, 折疊後之文字對應至最先出現之名稱
    let kpName = new Map()

    return (name) => {
        let s = String(name)
        let k = fold(s)
        if (!kpName.has(k)) {
            kpName.set(k, s)
        }
        return kpName.get(k) !== s
    }
}


export default genIsCaseDup
