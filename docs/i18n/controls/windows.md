# Windows instructions

## Windows 11, build 26100.1

Use the [Windows 11 Languages and Optional Features image from Microsoft](https://learn.microsoft.com/en-us/azure/virtual-desktop/windows-11-language-packs) for 24H2 and 25H2. The table comes from the language packs on that image, read without installing or launching anything. Use the corresponding client language pack in `LanguagesAndOptionalFeatures`. The Vietnamese and Indonesian files are language interface packs. This image lacked an equivalent Hindi pack.

- Downloads comes from `shell32.dll.mui` string 21798, also confirmed at 30603 and 30613.
- The menu name comes from `Taskbar.dll.mui` string 1361. Some translations use different wording for the separate Start button at 578. The instructions refer to the menu.
- The two camera permission labels come from `Windows.UI.SettingsAppThreshold.<locale>.pri`. Check the category above the location, camera, and microphone summary, then the entry in the list of app permissions. The game uses these in `i18n/locales/<tag>/rooms.json`.

| Pack | Downloads | Start menu | Privacy & security | Camera |
| --- | --- | --- | --- | --- |
| en-us | Downloads | Start menu | Privacy & security | Camera |
| es-es | Descargas | Menú Inicio | Privacidad y seguridad | Cámara |
| vi-vn | Tải xuống | Menu Bắt đầu | Quyền riêng tư và bảo mật | Camera |
| zh-cn | 下载 | “开始”菜单 | 隐私和安全性 | 摄像头 |
| zh-tw | 下載 | [開始] 功能表 | 隱私權與安全性 | 攝影機 |
| pt-br | Downloads | Menu Iniciar | Privacidade e segurança | Câmera |
| ar-sa | التنزيلات | ‏‏القائمة "ابدأ" | الخصوصية والأمان | الكاميرا |
| de-de | Downloads | Startmenü | Datenschutz und Sicherheit | Kamera |
| fr-fr | Téléchargements | Menu Démarrer | Confidentialité et sécurité | Caméra |
| id-id | Unduhan | Menu Mulai | Privasi dan keamanan | Kamera |
| it-it | Download | Menu Start | Privacy e sicurezza | Videocamera |
| ja-jp | ダウンロード | スタート メニュー | プライバシーとセキュリティ | カメラ |
| ko-kr | 다운로드 | 시작 메뉴 | 개인 정보 및 보안 | 카메라 |
| pl-pl | Pobrane | Menu Start | Prywatność i zabezpieczenia | Kamera |
| ru-ru | Загрузки | Меню "Пуск" | Конфиденциальность и защита | Камера |
| th-th | ดาวน์โหลด | เมนูเริ่ม | ความเป็นส่วนตัวและความปลอดภัย | กล้อง |
| tr-tr | İndirilenler | Başlat menüsü | Gizlilik ve güvenlik | Kamera |
| uk-ua | Завантаження | Меню "Пуск" | Конфіденційність і безпека | Камера |

## SmartScreen

The guide uses illustrations. Check both states of the warning when the installer is unrecognized. [Microsoft’s instructions](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/publish-first-app) confirm the English sequence. The [SUCAVE manual](https://www.sbs.gob.pe/Portals/0/Manual%20SUCAVE.pdf#page=25) shows both Spanish screens, including the alternate action.

A [Vietnamese software installation guide](https://office.hasontech.vn/cai-dat/go-loi/) corroborates the Vietnamese wording. A native Vietnamese capture is still needed to confirm it. Treat other translated SmartScreen examples as unverified until checked against that specific dialog. The resource in `smartscreen.exe.mui` describes an offline connection error. The two Run anyway entries in `ieframe.dll.mui` belong to the browser. Neither establishes what the Windows installer prompt says.
