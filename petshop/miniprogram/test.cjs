'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sample = require('./sample')
const S = require('./store')
const clone = obj => JSON.parse(JSON.stringify(obj))
const docs = S.normalize(sample)
const tick = () => Math.floor(Date.now() / 1000)
const event = (id,delta=1) => ({currentTarget:{dataset:{id,delta}}})

test('小程序入口、配置及事件处理器存在', () => {
  const info = require('./app.json')
  const route = path.join(__dirname,info.pages[0])
  assert.equal(require('./project.config.json').compileType,'miniprogram')
  for (const ext of ['.wxss','.js','.json','.wxml']) assert.ok(fs.existsSync(route+ext))
  const content = fs.readFileSync(route+'.wxml','utf8')
  const page = fs.readFileSync(route+'.js','utf8')
  for (const event of content.matchAll(/bind(?:tap|input)="(\w+)"/g)) {
    assert.match(page,new RegExp(' '+event[1]+'\\('))
  }
  assert.equal(S.endpoint('https://shop.example.org/'),'https://shop.example.org')
  for (const bad of ['http://localhost','https://127.0.0.1','https://example.org?key=x','https://example.org/api','https://me@shop.example.org']) {
    assert.throws(()=>S.endpoint(bad))
  }
})
test('整数分与混合购物袋，库存、种类和单件上限', () => {
  const {items} = docs
  const bag = S.adjust(items,S.adjust(items,[],'P003',1),'S004',1)
  const v = S.view(items,bag,'护理','s004')
  assert.equal(v.list.length,1)
  assert.equal(v.lines.length,2)
  assert.equal(v.totalText,'30.50')
  assert.equal(S.money(1),'0.01')
  assert.throws(()=>S.money(1.1))
  const out = S.adjust(items,S.adjust(items,[],'P005',1),'P005',1)
  assert.throws(()=>S.adjust(items,out,'P005',1))
  assert.throws(()=>S.adjust(items,[{id:'S004',qty:99}],'S004',1))
  assert.throws(()=>S.adjust(items,Array.from({length:20},(_,i)=>({id:String(i)})),'S004',1))
  assert.throws(()=>S.normalize({...sample,items:sample.items.concat(sample.items[0])}))
  assert.throws(()=>S.normalize({...sample,items:[{...sample.items[0],price:1.5}]}))
})
test('库存下降、下架、资料变化后阻止旧单', () => {
  let bag = []
  for (const id of ['P001','P005','P005','P003']) bag = S.adjust(docs.items,bag,id,1)
  const raw = clone(sample)
  raw.items[0].price += 100
  raw.items[4].stock = 1
  raw.items.splice(2,1)
  const items = S.normalize(raw).items
  assert.throws(()=>S.checkout(items,bag,S.requestId()))
  const copy = S.sync(items,bag)
  assert.ok(copy.changed)
  assert.equal(copy.bag.length,2)
  assert.equal(copy.bag[0].price,9000)
  assert.equal(copy.bag[1].qty,1)
  const req = S.checkout(items,copy.bag,S.requestId())
  assert.match(req.requestId,/^[a-z0-9_-]{16,64}$/i)
  assert.deepEqual(Object.keys(req).sort(),['items','requestId'])
  assert.deepEqual(Object.keys(req.items[0]).sort(),['id','price','qty','version'])
})
test('金额不符、格式有误和过期码都不能展示', () => {
  const good = {code:'123456',total:1200,expires:tick()+100}
  assert.deepEqual(S.ticket(good,1200,tick()),good)
  for (const edit of [{total:1201},{expires:tick()},{code:'12345'},{code:123456},{code:'abc123'}]) {
    assert.throws(()=>S.ticket({...good,...edit},1200,tick()))
  }
})

// A minimal test host for page methods. It never connects to WeChat or a real shop.
function harness(t,preview=false) {
  const config = require('./config')
  const original = config.baseUrl
  config.baseUrl = preview ? '' : 'https://shop.example.org'
  const name = require.resolve('./pages/store/index')
  const host = {raw:clone(sample),posts:[],calls:0,modals:[],approved:true,store:{}}
  const savedWx = global.wx, savedPage = global.Page
  global.wx = {
    getStorageSync(key) { return host.store[key] && clone(host.store[key]) },
    setStorageSync(key,val) { host.store[key] = clone(val) },
    showModal(args) {
      host.modals.push(args.title)
      if (args.success) args.success({confirm:host.approved})
    },
    showToast() {},
    request(opts) {
      host.calls++
      assert.ok(!preview)
      if (opts.method === 'GET') {
        assert.equal(opts.url,config.baseUrl+'/api/catalog')
        return opts.success({statusCode:200,data:clone(host.raw)})
      }
      assert.equal(opts.url,config.baseUrl+'/api/quotes')
      host.posts.push(clone(opts.data))
      if (host.offline) return opts.fail()
      if (host.conflict) return opts.success({statusCode:409,data:{error:'资料已变'}})
      opts.success({statusCode:200,data:{code:'321456',expires:tick()+900,total:8900}})
    }
  }
  global.Page = definition => {
    host.page = Object.assign({},definition,{setData(patch) { Object.assign(this.data,patch) }})
  }
  host.boot = async function() {
    if (host.page) host.page.onUnload()
    delete require.cache[name]
    require(name)
    await host.page.onLoad()
    host.page.onShow()
    return host.page
  }
  t.after(() => {
    if (host.page) host.page.onUnload()
    global.wx = savedWx
    global.Page = savedPage
    config.baseUrl = original
    delete require.cache[name]
  })
  return host
}
test('离线模式零请求、不生成虚假码，购物袋读档', async t => {
  const h=harness(t,true)
  const p=await h.boot()
  p.change(event('P001'))
  p.change(event('S004'))
  p.showBag()
  await p.checkout()
  assert.equal(p.data.pass,null)
  assert.equal(h.calls,0)
  assert.deepEqual(h.modals,['离线样品预览'])
  const fresh=await h.boot()
  assert.equal(fresh.data.totalText,'101.00')
})
test('门店更新价格须重审，取消确认不发送订单', async t => {
  const h=harness(t)
  const p=await h.boot()
  p.change(event('P001'))
  h.raw.items[0].price=9100
  await p.checkout()
  assert.equal(p.data.total,9100)
  assert.equal(h.modals.length,0)
  assert.match(p.data.hint,/已更新/)
  h.approved=false
  await p.checkout()
  assert.equal(h.modals.length,1)
  assert.equal(h.posts.length,0)
})
test('重复点击只发一次，超时重试保留编号，成功后读档并结束展示', async t => {
  const h=harness(t)
  const p=await h.boot()
  p.change(event('P001'))
  h.offline=true
  await Promise.all([p.checkout(),p.checkout()])
  assert.equal(h.posts.length,1)
  assert.equal(p.data.pass,null)
  assert.match(p.data.error,/网络/)
  const q=await h.boot()
  h.offline=false
  await q.checkout()
  assert.deepEqual(h.posts[0],h.posts[1])
  assert.equal(q.data.pass.code,'321456')
  const r=await h.boot()
  assert.equal(r.data.pass.code,'321456')
  assert.equal(r.data.count,0)
  await r.forget()
  assert.equal(r.data.pass,null)
})
test('门店明确返回冲突，刷新后使用新请求编号', async t => {
  const h=harness(t)
  const p=await h.boot()
  p.change(event('P001'))
  h.conflict=true
  await p.checkout()
  assert.match(p.data.error,/资料已变/)
  await p.refresh()
  h.conflict=false
  await p.checkout()
  assert.notEqual(h.posts[0].requestId,h.posts[1].requestId)
})
