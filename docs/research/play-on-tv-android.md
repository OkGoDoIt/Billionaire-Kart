# Play on TV from Android

Researched December 22, 2026, from Android's source, Google's and the makers' pages, and public issue trackers. **None of it was tried on a real phone or TV**: nobody here has one. It ran on emulators with Android 8, 11, 14, 16, and 17 ([results](#on-emulators)). "Reported" is one or a few people on a named device. The [iPhone research](play-on-tv.md) covers what players expect from the feature itself.

## What the app does, and why

| Situation | What happens | Why |
| --- | --- | --- |
| A cable, or Miracast (Samsung's Smart View and most makers' own casting) | The game moves to the TV by itself, and the phone becomes the controller | Android gives both a screen that an app can draw on, also while it is only mirroring the phone |
| Google Cast (Pixel's Cast, Google Home) | The TV copies the phone and the game stays playable there. **Play on TV** is offered | Reported to work once after a restart and then only to mirror. A screen can stay in the list after its cast has ended, and the picture is about half a second late |
| A folding phone's cover or inner screen, a handheld's second panel, a phone's rear screen | Nothing | They are not TVs |
| A live stream, a recording, Discord's screen share | Nothing | To Android they look like a screen, too |
| Samsung DeX or a phone's desktop on the TV, with the game in a window there | Nothing. It is a game in a window | The app may not cover the screen its own window is on |
| Android TV, Chromebooks, cars | Not offered | |
| The system will not say what a screen is | Offered, never by itself | |

## Telling a TV from any other screen

This is the part that went wrong for others. Two emulators shipped the same feature in December 2026. [PPSSPP 2.0](https://github.com/hrydgard/ppsspp/issues/23311) and [ARMSX3 1.9.4](https://github.com/ARMSX2/ARMSX3/issues/409) went black with "Playing on TV" on a handheld with one screen and nothing plugged in. Both had taken any second screen for a TV.

- **Android's presentation flag is not enough.** The second panels of the AYN Thor and AYANEO Pocket DS, the cover of a Galaxy Z Flip7, the back of a Xiaomi 18 Pro, and a panel that does not exist on the AYN Odin 2 all carry it.
- **The name, the shape, and Android's own "built in" mark** each fail on at least one of these devices.
- **How the screen is connected** works. `Display.getType()` is hidden from the documentation but open to apps on Android 8 to 17, with the same numbers throughout: 1 built in, 2 cable, 3 Miracast, 4 simulated, 5 made by an app. The same word is in `Display.toString()`, which is the fallback.
- **Google Cast** is a screen made by an app, and the app is `com.google.android.gms`. The last public record of one is from [2017](https://gist.github.com/PJBrs/27d741afebde4032fd97509b842af891).
- **On Android 8 to 10** every second panel counts as a cable. A screen that stands upright is therefore only offered.

If the app is wrong all the same, **Play here** brings the game back. A screen that is sent away within seconds twice running is only offered from then on, also after a restart, because a wrong screen never gets unplugged.

## Rules Android has for the TV's window

The window is a [`Presentation`](https://developer.android.com/reference/android/app/Presentation). Opening the app itself on the TV is refused on many phones that only mirror.

- **It can be refused although the TV is fine.** Android 17 allows one such window for each screen, never on the screen the app is on. In Android 17 QPR2, a TV that shows a desktop also needs the app to be the one in front ([source](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android17-qpr2-release/services/core/java/com/android/server/wm/PresentationController.java)). Another app was refused four or five times in a row and then allowed. So the app asks up to 12 times over three seconds, and the game stays on the phone meanwhile. Some phones throw a plain `RuntimeException`.
- **Up to Android 11 it closes when the TV changes its size**, without saying that the TV is gone. From Android 12 on it stays.
- **On Android 11 the next window needs a context of its own.** Android remembers a screen's size for as long as the app runs, and closes a window at once that starts with an old one. Android 8 did not do this in a test; 9 and 10 were not tried and get the same treatment. Android remembers one size for each configuration, so the app gives every window a new one (`TvDisplay.fresh`). Without it, the game could not go back to a TV that had changed its size until the TV was connected anew.
- **It survives the app leaving the screen.** Android leaves the last picture on the TV, so the app closes it in `onStop`.
- **Never `hide()` it.** Android 17 destroys it.
- **It must not take the focus.** Otherwise controllers and keys go to it, and Back closes it.
- **A phone that is locked, or too hot, turns the TV off.** The app keeps the phone awake. Heat looks like an unplugged cable: the race waits on the phone.
- **A plugged-in TV is invisible to apps** until the player has answered Android's "Connect to external display".
- **Desktop, the other answer to that question, puts Android's own home screen on the TV and in front.** The app is refused a window until it is in front again. The game stays on the phone, whole and playable, with **Play on TV** lit, and the first touch moves it. Taking the front by force was left out: the player has just asked for a desktop. The guide says to choose **Mirror**, which moves the game at once.

## Moving the game's page

Confirmed on an Android 16 emulator with WebView 133:

- The page, its graphics, and its sound survive the move in both directions.
- The TV's window has to be on the screen first. Moved into a window that is still opening, the page is hidden for a moment, which pauses a race and silences the game.
- Moving takes about 0.2 seconds once the controller is ready, on an emulator.
- A WebView keeps the density of the phone. A 1080p TV would be 732 by 412 CSS pixels on a phone with a density of 2.625, and 480 by 270 on one with 4. The app lays the page out at 540 high, as on an Android TV, and scales the view.
- It also draws at the phone's rate, so the phone's window asks for the TV's.
- Keys and sticks arrive at the phone's window. The activity hands them on.
- All pages of an app share one process. A crash ends the game and the controller together, and a controller's touch can wait for the game's current frame.

## What players tap

Phones and TVs need the same wireless system, and there are two that do not talk to each other.

| Phone | Button | System |
| --- | --- | --- |
| Pixel, Motorola, Sony from 2026, Nothing | Cast (Android 14 and older: Screen Cast) | Google Cast |
| Samsung Galaxy | Smart View, in every language | Miracast |
| Xiaomi, Redmi, POCO | Cast | differs by model |
| OnePlus, OPPO, realme | Screencast | Miracast |
| vivo; Honor and Huawei | Smart Mirroring; Wireless Projection | Miracast |

- Google TV, Chromecast, and Vizio take Google Cast. Roku, Fire TV, and most Samsung and LG sets take Miracast. Samsung sets from 2024 take Google Cast from apps; whether they take a phone's whole screen is unknown. A Galaxy reaches a Google TV through the Google Home app.
- Android 14 and later ask what to cast and start on **one app**. The steps say **Cast entire screen**.
- Many phones send no picture over USB-C: every Galaxy A but one, Pixels before the 8, and most cheap phones.
- Sources, and the words in 18 languages: [Android controls](../i18n/controls/android.md#casting-to-a-tv).

## On emulators

December 22, 2026, with a simulated TV. Android 17 ran the public download and a debug build, 11, 14, and 16 a debug build, and 8 the app's own TV code around a small test page, because its web engine is too old for the game.

| Android | Moves by itself, keys, Home and back, unplugged again and again | Also |
| --- | --- | --- |
| 8.0 | Works | Lock, rotation, **Play here**, and a TV that changes its size |
| 11 | Works, with a current web engine | A race that goes on while it moves, and a TV that changes its size. A simulated controller needs Android 12 |
| 14 | Works | A controller, its loss, and volume |
| 16 | Works | A controller; phone, fold, and tablet; right to left; and an update in place |
| 17 | Works after **Mirror**; after **Desktop**, with the next touch | A controller. **Cancel** and a built-in second panel leave the game on the phone |

On a phone's first start, Android's own "Viewing full screen" note is in front. The game moves once it is closed.

## Not known

- Any of this on a real phone with a real TV: delay, sound, heat, and how long the picture takes to appear.
- The game on a Samsung phone while DeX is on the TV. Two reports disagree.
- Whether a second Google Cast works when the newest of two cast screens is chosen, which is what the app does.
- Motorola, Honor, vivo, Oppo, Sony, and Huawei on Android 16 and 17: no usable report was found.
- Speed of a TV at 4K and 30 pictures a second. The app asks for a mode at 60. OnePlus and Xiaomi phones are reported to ignore that.
