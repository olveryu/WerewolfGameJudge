var BASE_URL = 'https://werewolfgamer.com/'
var API_URL = 'https://api.werewolfjudge.eu.org'

var entering = { icon: 'wait', title: '正在进入…' }
var checking = { icon: 'retry', title: '正在检查网络…' }
var recovered = { icon: 'back', title: '网络已恢复', hint: '正在进入…' }
var offline = { icon: 'off', title: '暂时无法连接', hint: '请检查网络设置，再试一次。', retry: true }
var unknown = { icon: 'check', title: '无法检测网络状态', hint: '请稍后再试一次。', retry: true }
var failed = { icon: 'fail', title: '页面加载失败', hint: '请检查网络后重新加载。', retry: true }

Page({
  data: {
    url: '',
    splashBg: '/images/splash-bg.webp',
    status: entering
  },

  onLoad(options) {
    var self = this

    wx.setKeepScreenOn({ keepScreenOn: true })

    // 确定目标页面 URL
    self._targetUrl = options.url ? decodeURIComponent(options.url) : BASE_URL

    self._nonce = options.nonce
    self._onNetworkChange = function (res) {
      self._applyNetwork(res.isConnected)
    }
    wx.onNetworkStatusChange(self._onNetworkChange)
    self._checkNetwork(false)
  },

  onUnload() {
    this._unloaded = true
    wx.offNetworkStatusChange(this._onNetworkChange)
  },

  /** 微信推送的网络状态优先于尚未返回的检测结果。 */
  _checkNetwork(retrying) {
    var self = this
    var check = {}
    self._pendingCheck = check
    wx.getNetworkType({
      success: function (res) {
        if (self._pendingCheck === check) self._applyNetwork(res.networkType !== 'none')
      },
      fail: function () {
        if (self._unloaded || self._pendingCheck !== check) return
        console.warn('Network check failed')
        if (retrying) {
          self.setData({ status: unknown })
        } else {
          // 首次无法确认网络时，仍让 web 端尝试加载。
          self._applyNetwork(true)
        }
      }
    })
  },

  _applyNetwork(connected) {
    this._pendingCheck = null
    if (this._unloaded || this.data.url) return
    var wasOffline = this._offline
    this._offline = !connected
    if (!connected) {
      this.setData({ status: offline })
      return
    }
    if (!this._claiming && !this._nonce) {
      this.setData({ url: this._targetUrl })
      return
    }
    if (wasOffline) this.setData({ status: recovered })
    if (this._claiming) return
    if (!wasOffline) this.setData({ status: entering })
    this._claiming = true
    this._claimAndEnter()
  },

  /** 一次性绑定可能在断网时结束。恢复后只进入页面，不重复绑定。 */
  _claimAndEnter() {
    var self = this
    function finish() {
      self._claiming = false
      self._nonce = null
      if (!self._unloaded && !self._offline) self.setData({ url: self._targetUrl })
    }
    wx.login({
      success: function (res) {
        if (self._unloaded) return
        if (!res.code) {
          console.warn('WeChat login returned no code')
          finish()
          return
        }
        wx.request({
          url: API_URL + '/auth/wechat-claim',
          method: 'POST',
          header: { 'Content-Type': 'application/json' },
          data: { code: res.code, nonce: self._nonce },
          success: function (resp) {
            if (resp.statusCode !== 200) console.warn('wechat-claim failed:', resp.statusCode)
          },
          fail: function () {
            console.warn('wechat-claim request failed')
          },
          // 绑定失败不阻止进入，web 端有独立登录流程。
          complete: finish
        })
      },
      fail: function () {
        console.warn('WeChat login failed')
        finish()
      }
    })
  },

  /** 重试：检查网络后重新加载 */
  onRetry() {
    if (this._unloaded || this.data.url || !this.data.status.retry) return
    this.setData({ status: checking })
    this._checkNetwork(true)
  },

  /** 切后台 — 关闭屏幕常亮，减少功耗 */
  onHide() {
    wx.setKeepScreenOn({ keepScreenOn: false })
  },

  /** 回前台 — 恢复屏幕常亮 */
  onShow() {
    wx.setKeepScreenOn({ keepScreenOn: true })
  },

  onMessage(_e) {
    // No-op — lastUrl restoration removed; share links use options.url
  },

  onError() {
    if (this._unloaded || !this.data.url) return
    console.error('web-view load error')
    this.setData({ url: '', status: failed })
  },

  onShareAppMessage(options) {
    var webViewUrl = options.webViewUrl || ''
    var match = webViewUrl.match(/\/room\/([A-Za-z0-9]+)/)
    if (match) {
      return {
        title: '来一起玩狼人杀！房间 ' + match[1],
        path: '/pages/index/index?url=' + encodeURIComponent(webViewUrl)
      }
    }
    return {
      title: '狼人面杀电子裁判助手',
      path: '/pages/index/index'
    }
  },

  onShareTimeline() {
    return {
      title: '狼人面杀电子裁判助手',
      query: ''
    }
  },

  onAddToFavorites() {
    return {
      title: '狼人面杀电子裁判助手',
      query: ''
    }
  }
})
