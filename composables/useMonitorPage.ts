/** A page is an explicit view, never the complete monitor inventory. */
// 群組、類型、狀態、搜尋都在伺服器端篩選（不是只篩目前這一頁）；每頁筆數可選並記在瀏覽器。
export const MONITOR_PAGE_SIZES = [12, 24, 48, 96, 200] as const
const PAGE_SIZE_KEY = 'sealwatch.monitorPageSize'
/** initial.type：網址帶的型別篩選（如 /monitors?type=bruno-suite）；在第一次請求前就設好，避免先送一次未篩選的請求 */
export function useMonitorPage(initial:{type?:string}={}){
 const search=ref(''),status=ref('all'),type=ref(initial.type||'all'),group=ref(''),cursor=ref<string|null>(null),previous=ref<(string|null)[]>([]),querySearch=ref(''),sequence=ref(0)
 const pageSize=ref<number>(24)
 if(import.meta.client){try{const saved=Number(localStorage.getItem(PAGE_SIZE_KEY));if((MONITOR_PAGE_SIZES as readonly number[]).includes(saved))pageSize.value=saved}catch{/* 不能用 storage 就用預設 */}}
 let debounce:ReturnType<typeof setTimeout>|undefined
 watch(search,value=>{clearTimeout(debounce);debounce=setTimeout(()=>querySearch.value=value.trim(),250)})
 watch([querySearch,status,type,group,pageSize],()=>{cursor.value=null;previous.value=[];sequence.value++})
 watch(pageSize,value=>{if(import.meta.client)try{localStorage.setItem(PAGE_SIZE_KEY,String(value))}catch{/* 忽略 */}})
 const query=computed(()=>({limit:pageSize.value,search:querySearch.value,status:status.value,type:type.value==='all'?'':type.value,...(group.value?{groupId:group.value}:{}),...(cursor.value?{cursor:cursor.value}:{})}))
 const {data,pending,error,refresh}=useFetch<any>('/api/v1/monitors',{query,headers:useRequestHeaders(['cookie'])})
 const {data:summaryData,refresh:refreshSummary}=useFetch<any>('/api/v1/monitors/summary',{headers:useRequestHeaders(['cookie'])})
 const monitors=computed<any[]>(()=>data.value?.data||[]),page=computed(()=>data.value?.page),summary=computed(()=>summaryData.value?.data||{total:0,up:0,down:0,pending:0,unknown:0,paused:0,maintenance:0,stale:0})
 // 篩選後的總數與頁碼（API 回 page.total；舊版 API 沒有就用環境總數）
 const filteredTotal=computed<number>(()=>Number.isFinite(page.value?.total)?Number(page.value.total):summary.value.total)
 const pageNumber=computed(()=>previous.value.length+1)
 const pageCount=computed(()=>Math.max(1,Math.ceil(filteredTotal.value/pageSize.value)))
 function next(){if(!page.value?.nextCursor)return;previous.value.push(cursor.value);cursor.value=page.value.nextCursor;sequence.value++}
 function back(){if(!previous.value.length)return;cursor.value=previous.value.pop()!;sequence.value++}
 function first(){if(!previous.value.length)return;cursor.value=null;previous.value=[];sequence.value++}
 async function reload(){await Promise.all([refresh(),refreshSummary()])}
 onBeforeUnmount(()=>clearTimeout(debounce))
 return {search,status,type,group,pageSize,monitors,pending,error,page,summary,filteredTotal,pageNumber,pageCount,next,back,first,canBack:computed(()=>previous.value.length>0),refresh:reload,sequence}
}
