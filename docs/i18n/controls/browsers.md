# Browser controls for installation, downloads, and casting

Use the menu label from the corresponding browser and action. English names are shared across some dialogs that use different terms in other languages.

## How the labels were verified

* Find the installed Google Chrome **159.0.8154.113** language files under Google Chrome Framework.framework/Versions/Current/Resources. Chromium defines the [menu and installation actions](https://chromium.googlesource.com/chromium/src/+/main/chrome/app/generated_resources.grd) and [casting actions](https://chromium.googlesource.com/chromium/src/+/main/chrome/app/media_router_strings.grdp). In this Chrome build the Cast, save, and share group uses ID 7684 and its install item uses 8253. Other checks used 8201, 2087, 7683, 296, 161, 2357, 2355, 2356, and 2384. Stop casting agrees across the three control IDs 2384, 8550, and 35406.
* See Google’s [desktop installation guide](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DDesktop&hl=en) in each locale and its [casting guide](https://support.google.com/chrome/answer/3228332?hl=en). Use the displayed menu label when a help article uses different terminology. The descriptions of the three-dot menu come from Google’s localized help for German, Russian, and Vietnamese.
* For Edge, consult Microsoft’s [stable package index](https://packages.microsoft.com/repos/edge/dists/stable/main/binary-amd64/Packages.gz) and the verified official [Edge 159.0.4402.72 desktop package](https://packages.microsoft.com/repos/edge/pool/main/m/microsoft-edge-stable/microsoft-edge-stable_159.0.4402.72-1_amd64.deb) before extracting just its locale resources. Its SHA-256 is `1cb6ff43d6bb9cb388353a1bc905a04c758bcb22a82aae6e7f1cef5ed8e159ea`. No executable was installed or run.
* Microsoft's [Edge installation guide](https://support.microsoft.com/en-us/edge/install-manage-or-uninstall-apps-in-microsoft-edge) confirms the menu hierarchy. Check the translations against Edge's own Settings and more, More tools, Apps, Install this site as an app, and Install strings using IDs 1837, 11160, 2539, 19792, and 11696 in this build.
* The Edge download action after the ellipsis uses the context-menu **Keep** at 11550. This differs from the standalone dialog button in German, Turkish, Russian, and Thai. IDs 19651 and 19656 belong to the SmartScreen confirmation group with the publisher and file details, and 21466 independently matches **Keep anyway**. No warning was triggered and no file was allowed through a warning.
* Match English resource IDs against each browser’s own language files, including aliases. These IDs can change between releases. Remove mnemonic markers and normalize Unicode before comparing.

## Controls in the Windows guide

The final install instruction now follows the selected browser using the same tab switch as the menu instructions. In Ukrainian and Hindi the browser buttons have different names. All other languages have the same label on these buttons.

| Locale | Chrome install | Edge install | Edge download menu | Edge details | Edge confirmation |
| --- | --- | --- | --- | --- | --- |
| es | Instalar | Instalar | Conservar | Mostrar más | Mantener de todos modos |
| zh-Hans | 安装 | 安装 | 保留 | 显示更多 | 仍然保留 |
| zh-Hant | 安裝 | 安裝 | 保留 | 顯示更多 | 仍要保留 |
| vi | Cài đặt | Cài đặt | Tiếp tục | Hiển thị thêm | Vẫn tiếp tục |
| th | ติดตั้ง | ติดตั้ง | เก็บ | แสดงเพิ่มเติม | เก็บไว้ต่อไป |
| ru | Установить | Установить | Оставить | Показать больше | Все равно сохранить |
| fr | Installer | Installer | Conserver | Afficher plus | Conserver quand même |
| pt-BR | Instalar | Instalar | Manter | Mostrar mais | Manter mesmo assim |
| de | Installieren | Installieren | Behalten | Mehr anzeigen | Trotzdem beibehalten |
| ja | インストール | インストール | 保存 | 詳細表示 | 保持する |
| pl | Zainstaluj | Zainstaluj | Zachowaj | Pokaż więcej | Zachowaj mimo to |
| ko | 설치 | 설치 | 유지 | 더 보기 | 그래도 계속 |
| tr | Yükle | Yükle | Tut | Daha fazla göster | Yine de sakla |
| uk | Установити | Інсталювати | Зберегти | Показати ще | Зберегти |
| it | Installa | Installa | Mantieni | Mostra dettagli | Conserva comunque |
| id | Instal | Instal | Simpan | Tampilkan selengkapnya | Tetap simpan |
| hi | इंस्टॉल करें | स्थापना करें | रखें | अधिक दिखाएँ | किसी भी तरह बनाए रखें |
| ar | تثبيت | تثبيت | احتفاظ | إظهار المزيد | الاحتفاظ على أي حال |

## Boundaries and repeatability

The Edge resources came from Microsoft's Linux desktop package and the Chrome resources from the installed macOS application. SmartScreen text, available actions, and menu placement can vary with Windows build, security policy, extension state, and browser release. This review does not cover mobile Chrome, Google Home, Windows OS dialogs, Steam client menus, or Safari. A single Spanish catalog follows Spanish as shipped in Spain. Both browsers also ship es-419 with some different labels.

Run `node tools/i18n/download-guide-check.mjs --site . --lang hi,uk` after rebuilding the packs. Check the installation path in both browser tabs. Verify with the desktop products when possible, especially after browser updates.
