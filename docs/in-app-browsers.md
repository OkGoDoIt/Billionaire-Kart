# Out of other apps' browsers

A link pressed in Threads, Instagram, and most other apps opens in a browser inside that app. The game cannot be installed there and plays badly. So the site hands these visitors to the phone's own browser, with the whole address, as soon as they arrive.

## How it goes

1. nginx knows these browsers by their user agent (`$bkart_way_out` in [the site's rules](../ops/nginx/billionaire-kart.conf)) and lets the server answer: [`WayOut.cs`](../server/src/BillionaireKart.Server/Web/WayOut.cs). Every other visitor gets the page itself, from nginx.
2. The server's page holds one `<meta http-equiv="refresh">` to the app's own way out. It fetches nothing, because WebKit follows that line only when a page is complete. A script cannot do this: apps drop what a script opens without a press.
3. If the app does nothing, two buttons appear after a second and a half: "Open in browser", which tries again with a press, and "Play here", which stays for half an hour (`bk_stay`).
4. Apps that want a press (Facebook on an iPhone) get the normal page, and Play is that press: [`way-out.js`](../src/platform/way-out.js). The game's install sheet has the same button. If nothing happens, Play goes on to the game where they are, and the sheet shows the steps in the app's menu.

If the server does not answer, nginx shows the normal page.

## What works where

Another domain changes nothing: an app chooses its browser by its own settings, not by the address. None of these companies documents a way out except LINE and KakaoTalk, so these come from people who tried them on phones in 2026. An app may stop any of them with an update.

| App | iPhone | Android |
|---|---|---|
| Threads | By itself: `barcelona://extbrowser/?url=` | By itself: `intent:` |
| Instagram | By itself, but Instagram asks first: `instagram://extbrowser/?url=` | By itself: `intent:` |
| Facebook | With a press: `x-safari-https:` in a new window | By itself: `intent:` |
| Messenger | By itself: `x-safari-https:` | By itself: `intent:` |
| LinkedIn | By itself: `x-safari-https:` | Steps only |
| LINE | By itself: `?openExternalBrowser=1` | The same |
| KakaoTalk | By itself: `kakaotalk://web/openExternal?url=` | The same |
| TikTok, WeChat, Snapchat | Steps only | Steps only |
| Unknown apps | With a press, from the install sheet: `x-safari-https:` | Steps only: an unknown app may show an error for an `intent:` |

Tried here: the pages, addresses, presses, and hand-over to Safari, in an iPhone simulator with an app that stands in for Threads, Instagram, and Facebook. **Not** tried here: the real apps, which no simulator has. Reports disagree about some of them.

Sources: [what escapes Instagram in 2026](https://plugwith.me/blog/what-escapes-instagram-in-app-browser-in-2026/), [inapp-debugger](https://github.com/shalanah/inapp-debugger) and [its issue 16](https://github.com/shalanah/inapp-debugger/issues/16), [InAppBrowser-Escaper](https://github.com/jeonghunn/InAppBrowser-Escaper/issues/2), [the refresh for Instagram on iPhones](https://jhrun.com/2026/07/inappbrowserescaper-v1-0-1-improved-instagram-ios-escape/), and [a report that nothing works](https://dev.to/denis_zaiarnyi_f0b120d959/getting-users-out-of-instagram-telegram-and-viber-in-app-browsers-what-actually-works-in-2026-3140).

## Seeing whether it works

The address in the new browser carries `out`, which the visit keeps (`context->>'out'` in `analytics_visits`, and in words on the visit's page in the admin):

- `threads`: went by itself.
- `threads-tap`: went with a press.
- `stayed`: chose "Play here".

A visit from inside the app without `out` never saw the page, or its app wants a press. If an app stops letting visitors go, its `stayed` visits rise and the plain ones fall. Then change its row in `WayOut.cs`, `way-out.js`, and the nginx rule.

## Where a visit came from

The new browser is not told which page sent it. The visit takes its source from, in this order, `utm_source`, the referrer, `out`, and the mark a site puts on its links (`ttclid` is TikTok's). `fbclid` is shared by Facebook, Instagram, and Threads, so alone it names none of them. All five `utm_` tags are kept. Of the marks only the name is kept, never the value, which stands for one person's click.
