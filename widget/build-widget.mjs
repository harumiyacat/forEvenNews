// Muse が書いた news.json から、ダッシュボードのウィジェット用の widget.json を作る。
// ウィジェットは計算ができないので、アイコン画像(base64)もここで入れておく。
// GitHub Actions(.github/workflows/widget.yml)が news.json の更新ごとに実行する。
// 実行: node build-widget.mjs <news.json> <widget.json>
import { readFileSync, writeFileSync } from 'node:fs'
import { renderIcon } from './icons.mjs'

/** Muse が書く天気の名前 → アイコン。書き方が少し違っても拾えるよう、含まれる語で決める */
export function weatherIconName(label) {
  const s = String(label ?? '')
  if (/雷|thunder/i.test(s)) return 'thunder'
  if (/雪|みぞれ|snow/i.test(s)) return 'snow'
  if (/雨|rain|drizzle/i.test(s)) return 'rain'
  if (/霧|もや|fog|mist/i.test(s)) return 'fog'
  if (/晴/.test(s) && /くもり|曇/.test(s)) return 'partly'
  if (/partly/i.test(s)) return 'partly'
  if (/晴|sun|clear/i.test(s)) return 'sun'
  return 'cloud'
}

export function sunIconName(kind) {
  return /入|set/i.test(String(kind ?? '')) ? 'sunset' : 'sunrise'
}

const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`

const TEXT_FIELDS = {
  widget_weather: '天気: 更新待ち',
  widget_sun_time: '--:--',
  widget_rain: '--',
  widget_rain2: '',
  widget_weekly: '週間降水確率\n--',
  widget_news_short: '・ニュース: 更新待ち',
  widget_news: '・ニュース: 更新待ち',
}

export function buildWidget(news) {
  const out = {}
  for (const [k, def] of Object.entries(TEXT_FIELDS)) {
    out[k] = typeof news[k] === 'string' ? news[k] : def
  }
  out.widget_img_weather = dataUrl(renderIcon(weatherIconName(news.widget_icon)))
  out.widget_img_sun = dataUrl(renderIcon(sunIconName(news.widget_sun_kind)))
  out.widget_img_rain = dataUrl(renderIcon('umbrella'))
  out.updated_at = typeof news.updated_at === 'string' ? news.updated_at : null
  return out
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('build-widget.mjs')) {
  const [src = 'news.json', dst = 'widget.json'] = process.argv.slice(2)
  const news = JSON.parse(readFileSync(src, 'utf8').replace(/^﻿/, ''))
  writeFileSync(dst, JSON.stringify(buildWidget(news), null, 2) + '\n')
  console.log(`${dst} を書き出しました`)
}
