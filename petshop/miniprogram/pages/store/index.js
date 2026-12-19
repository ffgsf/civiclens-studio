'use strict'
const S = require('../../store')
const config = require('../../config')
const unix = () => Math.floor(Date.now() / 1000)
const storageKey = 'pawprint.cart.v1.' + (config.baseUrl || 'preview')

function api(path, data) {
  return new Promise((resolve,reject) => wx.request({
    url:S.endpoint(config.baseUrl) + path, method:data ? 'POST' : 'GET',
    data, timeout:12000,
    header:{'Content-Type':'application/json'},
    success(res) {
      if (res.statusCode >= 200 && res.statusCode < 300) return resolve(res.data)
      const hint = res.data && res.data.error
      const err = new Error(typeof hint === 'string' ? hint.slice(0,120) : '门店服务暂不可用，请稍后再试。')
      err.conflict = data && res.statusCode === 409
      reject(err)
    },
    fail() { reject(new Error('没有连上门店，请检查网络后重试。')) }
  }))
}
function confirm(title,content,confirmText) {
  return new Promise(resolve => wx.showModal({
    title,content,confirmText,confirmColor:'#136449',
    success(res) { resolve(res.confirm) },fail() { resolve(false) }
  }))
}
function tip(title) { wx.showToast({title,icon:'none'}) }

Page({
  data:{
    preview:config.baseUrl === '',shop:'爪印小店',busy:false,loaded:false,
    categories:[],category:'',query:'',list:[],lines:[],count:0,total:0,totalText:'0.00',
    error:'',hint:'',open:false,pass:null,clock:'',storageWarning:false
  },
  onLoad() {
    this.catalog = []
    this.bag = []
    this.key = ''
    let saved
    try { saved = wx.getStorageSync(storageKey) } catch (_) { this.setData({storageWarning:true}) }
    if (saved && Array.isArray(saved.bag)) {
      this.bag = saved.bag
      if (typeof saved.key === 'string' && /^[a-z0-9_-]{16,64}$/i.test(saved.key)) this.key = saved.key
    }
    if (!this.data.preview && saved && saved.pass) {
      try {
        const pass = S.ticket(saved.pass,saved.pass.total,unix())
        this.bag = []
        this.key = ''
        this.setData({pass,passTotal:S.money(pass.total),open:true})
      } catch (_) { this.setData({hint:'原结账码已过期，请再次选购。'}) }
    }
    return this.refresh()
  },
  onShow() { this.watch() },
  onHide() { clearInterval(this.timer) },
  onUnload() { clearInterval(this.timer) },
  onPullDownRefresh() { this.refresh().finally(() => wx.stopPullDownRefresh()) },
  watch() {
    clearInterval(this.timer)
    if (!this.data.pass) return
    const tick = () => {
      const left = this.data.pass.expires - unix()
      if (left <= 0) {
        this.clearPass('结账码已过期。若尚未结账，请重新选购。')
        this.refresh()
        return
      }
      this.setData({clock:Math.floor(left / 60) + ':' + ('0' + left % 60).slice(-2)})
    }
    this.timer = setInterval(tick, 1000)
    tick()
  },
  save() {
    try {
      wx.setStorageSync(storageKey, {bag:this.bag,key:this.key,pass:this.data.pass})
      if (this.data.storageWarning) this.setData({storageWarning:false})
    } catch (_) { this.setData({storageWarning:true}) }
  },
  redraw(extra) {
    const state = Object.assign({},this.data,extra)
    this.setData(Object.assign({},extra,S.view(this.catalog,this.bag,state.category,state.query)))
  },
  async load() {
    const raw = this.data.preview ? require('../../sample') : await api('/api/catalog')
    const {shop,categories,items} = S.normalize(raw)
    const {bag,changed} = S.sync(items,this.bag)
    this.catalog = items
    this.bag = bag
    if (changed) this.key = ''
    const category = categories.includes(this.data.category) ? this.data.category : ''
    const hint = changed ? '价格或库存有变，已更新购物袋。请重新核对单价和数量。' : this.data.hint
    this.redraw({shop,categories,category,error:'',hint,loaded:true})
    this.save()
    return !changed
  },
  async refresh() {
    if (this.data.busy) return
    this.setData({busy:true,error:''})
    try { await this.load() }
    catch (e) { this.setData({error:e.message}) }
    finally { this.setData({busy:false}) }
  },
  search(e) { this.redraw({query:e.detail.value}) },
  resetFilters() { this.redraw({query:'',category:''}) },
  select(e) { this.redraw({category:e.currentTarget.dataset.name || ''}) },
  change(e) {
    if (this.data.busy || this.data.error) return
    if (this.data.pass) return this.showBag()
    const {id,delta} = e.currentTarget.dataset
    try {
      this.bag = S.adjust(this.catalog,this.bag,id,Number(delta))
      this.key = ''
      this.redraw({hint:''})
      this.save()
    } catch (err) { tip(err.message) }
  },
  showBag() { this.setData({open:true}) },
  hideBag() { if (!this.data.busy) this.setData({open:false}) },
  clearPass(hint) {
    clearInterval(this.timer)
    this.setData({pass:null,clock:'',open:false,hint})
    this.save()
  },
  async forget() {
    if (!this.data.pass || this.data.busy) return
    const pass = this.data.pass
    const ok = await confirm('结束展示？','这会清除本机的结账码。门店是否已收款请以店员核对结果为准。','清除')
    if (ok && this.data.pass === pass) {
      this.clearPass('已结束展示。可以重新选购。')
      this.refresh()
    }
  },
  async checkout() {
    if (this.data.busy || this.data.pass || !this.bag.length) return
    if (this.data.preview) {
      wx.showModal({title:'离线样品预览',content:'合计 ¥'+this.data.totalText+'。配置门店 HTTPS 服务后才可生成结账码。当前未发单、未付款。',showCancel:false})
      return
    }
    this.setData({busy:true,error:''})
    try {
      if (!await this.load()) return
      const ok = await confirm('提交给门店核价？',this.data.count+' 件，共 ¥'+this.data.totalText+
        '。仅生成到店结账码，不会扣款或预留库存。','生成码')
      if (!ok) return
      if (!this.key) this.key = S.requestId()
      this.save()
      const body = S.checkout(this.catalog,this.bag,this.key)
      const result = await api('/api/quotes',body)
      const pass = S.ticket(result,this.data.total,unix())
      this.bag = []
      this.key = ''
      this.redraw({hint:'',pass,passTotal:S.money(pass.total)})
      this.save()
      this.watch()
    } catch (e) {
      // A transport timeout is ambiguous. Reuse the same key until an explicit conflict.
      if (e.conflict) { this.key = ''; this.save() }
      this.setData({error:e.message})
    } finally { this.setData({busy:false}) }
  }
})
