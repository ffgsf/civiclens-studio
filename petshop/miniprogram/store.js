'use strict'
const icons = ['cat','dog','food','bath','toy','care','fish','bag']
const maxItems = 20
const maxQty = 99
function check(ok, text) {
  if (!ok) throw new Error(text || '门店数据无法核对，请下拉刷新。')
}
function text(x, limit = 100) {
  return typeof x === 'string' && x.length <= limit && x.trim().length > 0
}
function money(n) {
  check(Number.isSafeInteger(n) && n >= 0)
  return Math.floor(n / 100) + '.' + ('0' + n % 100).slice(-2)
}
function endpoint(raw) {
  if (raw === '') return ''
  check(typeof raw === 'string' && /^https:\/\/(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}\/?$/i.test(raw),
    '门店地址配置有误，请店主检查 HTTPS 域名。')
  return raw.replace(/\/$/, '')
}
function normalize(data) {
  check(data && text(data.shop) && Array.isArray(data.items))
  const ids = new Set()
  const categories = []
  const items = data.items.map(row => {
    check(row && text(row.id) && !ids.has(row.id))
    ids.add(row.id)
    check(text(row.name, 150) && text(row.category) && text(row.unit, 30))
    check(Number.isSafeInteger(row.price) && row.price > 0 && row.price <= 1e10)
    check(Number.isSafeInteger(row.version) && row.version > 0)
    const service = row.kind === 'service'
    check(service ? row.stock === null :
      row.kind === 'goods' && Number.isSafeInteger(row.stock) && row.stock >= 0)
    if (!categories.includes(row.category)) categories.push(row.category)
    const limit = service ? maxQty : Math.min(maxQty, row.stock)
    return {
      id:row.id,name:row.name,category:row.category,price:row.price,priceText:money(row.price),
      kind:row.kind,stock:row.stock,unit:row.unit,version:row.version,limit,
      icon:icons.includes(row.icon) ? row.icon : 'bag',
      status:service ? '到店确认时段' : limit === 0 ? '已售罄' :
        row.stock <= 3 ? '仅余 ' + row.stock + ' ' + row.unit : '有货'
    }
  })
  return { shop:data.shop, categories, items }
}
// Keep the cart as snapshots. If the shop edits prices or stock, ask for a new review.
function sync(items, saved) {
  const bag = []
  let changed = false
  if (!Array.isArray(saved)) return {bag, changed:true}
  for (const row of saved) {
    const item = row && items.find(it => it.id === row.id)
    if (!item || !item.limit || !Number.isSafeInteger(row.qty) || row.qty < 1 ||
      bag.length >= maxItems || bag.some(it => it.id === row.id)) {
      changed = true
      continue
    }
    const qty = Math.min(row.qty, item.limit)
    if (row.price !== item.price || row.version !== item.version || qty !== row.qty) changed = true
    bag.push({id:item.id, qty, price:item.price, version:item.version})
  }
  return {bag, changed}
}
function adjust(items, bag, id, delta) {
  const item = items.find(it => it.id === id)
  check(item && (delta === 1 || delta === -1))
  const current = bag.find(it => it.id === id)
  check(current || bag.length < maxItems, '每次最多选择 20 种')
  const qty = (current ? current.qty : 0) + delta
  check(qty >= 0 && qty <= item.limit, '已达可选数量')
  const next = bag.filter(it => it.id !== id)
  if (qty > 0) next.push({id, qty, price:item.price, version:item.version})
  return next
}
function view(items, bag, category, query) {
  const word = query.trim().toLowerCase()
  const lines = []
  let count = 0, total = 0
  const list = []
  for (const it of items) {
    const row = bag.find(r => r.id === it.id)
    const qty = row ? row.qty : 0
    const item = Object.assign({}, it, {qty})
    if (qty) {
      count += qty
      total += qty * it.price
      lines.push(Object.assign({},item,{sum:money(qty * it.price)}))
    }
    if ((!category || category === it.category) &&
        (it.name+' '+it.category+' '+it.id).toLowerCase().includes(word)) list.push(item)
  }
  return {list, lines, count, total, totalText:money(total)}
}
// A short correlation key for retries only. The server issues the customer code.
function requestId() {
  return 'wx_' + Date.now().toString(36) + '_' + Array.from({length:20},
    () => Math.floor(Math.random() * 36).toString(36)).join('')
}
function checkout(items, bag, key) {
  const result = sync(items,bag)
  check(result.bag.length && !result.changed, '商品已更新，请重新核对购物袋。')
  check(typeof key === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(key))
  return {items:result.bag, requestId:key}
}
function ticket(data, expected, now) {
  check(data && typeof data.code === 'string' && /^\d{6}$/.test(data.code) &&
    Number.isSafeInteger(data.expires) && data.expires > now &&
    data.total === expected && Number.isSafeInteger(expected) && expected > 0,
    '结账码已过期或金额不符，请刷新后重新确认。')
  return {code:data.code, expires:data.expires, total:data.total}
}
module.exports = {money, endpoint, normalize, sync, adjust, view, requestId, checkout, ticket}
