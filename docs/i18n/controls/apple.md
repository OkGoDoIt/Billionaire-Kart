# Apple installation and screen-sharing controls

These labels come from iOS 26.5 and 27.2 Simulator resources, macOS 27.2.1 resources, TestFlight 4.4.0, and Apple’s localized device guides. They cover the 18 translated packs.

## Sources and scope

- For iPhone and iPad, see the [Spanish iPhone guide](https://support.apple.com/es-es/guide/iphone/iphea86e5236/ios), [Vietnamese iPhone guide](https://support.apple.com/vi-vn/guide/iphone/iphea86e5236/ios), and each iPad guide linked below. Both iOS runtimes provided `ShareSheet.framework` and `SafariServices.framework` Localizable.strings. The relevant keys include `Share[Activity]`, `AddToHomeScreen[Activity]`, `Open as Web App`, and `Add`. “View More” comes from the localized iPad guide.
- Check mirroring against [Apple’s AirPlay guide](https://support.apple.com/vi-vn/102661) and each language of `MediaControls.framework/MediaControls.strings` (MIRRORING_TITLE and MIRRORING_STOP), `ControlCenterUI.framework/ControlCenterUI.strings` (CONTROL_CENTER_ADD_A_CONTROL), and `SpringBoard.app/SpringBoard.strings` (CONTROL_CENTER_DISCOVERABILITY and the TOP_AFFORDANCE_MENU_TITLE_MOVE_TO_EXTERNAL_DISPLAY and MOVE_TO_MAIN_DISPLAY keys). macOS terminology comes from ControlCenter.app’s ControlCenterDisplayableModule, Localizable, and AudioVideo localization tables. Mac and iOS mirroring differ in Indonesian.
- The [Apple TestFlight instructions](https://testflight.apple.com/) were checked against the installed TestFlight app’s APP_INSTALL_BUTTON_ACCEPT, INSTALL, UPDATE, and OPEN strings. Also check the iOS AppStoreComponents and macOS AppStoreKit offer buttons for Get, Install, and Open separately. In Polish, the installer and App Store use different verbs.
- Requests to the [public beta invitation](https://testflight.apple.com/join/Y2rcfSfc) with each pack’s regional Accept-Language header all kept “View in TestFlight” in English. The existing English caption preserves that wording. Translated explanations remain in the reader’s language.
- Compare the [Mac Safari instructions](https://support.apple.com/es-es/104996) against macOS Safari.framework’s Add to Dock and Allow download strings, and the installed Finder.app’s Applications and Downloads labels.

## Safari and Home Screen

| Pack | Apple iPad guide | Share | View More | Add to Home Screen | Open as Web App | Add |
| --- | --- | --- | --- | --- | --- | --- |
| es | [es-es](https://support.apple.com/es-es/guide/ipad/ipad8f1f7a29/ipados) | Compartir | Ver más | Añadir a pantalla de inicio | Abrir como app web | Añadir |
| vi | [vi-vn](https://support.apple.com/vi-vn/guide/ipad/ipad8f1f7a29/ipados) | Chia sẻ | Xem thêm | Thêm vào Màn hình chính | Mở dưới dạng ứng dụng web | Thêm |
| zh-Hans | [zh-cn](https://support.apple.com/zh-cn/guide/ipad/ipad8f1f7a29/ipados) | 分享 | 查看更多 | 添加到主屏幕 | 作为网页App打开 | 添加 |
| zh-Hant | [zh-tw](https://support.apple.com/zh-tw/guide/ipad/ipad8f1f7a29/ipados) | 分享 | 檢視更多內容 | 加入主畫面 | 打開為網頁App | 加入 |
| th | [th-th](https://support.apple.com/th-th/guide/ipad/ipad8f1f7a29/ipados) | แชร์ | ดูเพิ่มเติม | เพิ่มไปยังหน้าจอโฮม | เปิดเป็นแอปหน้าเว็บ | เพิ่ม |
| ru | [ru-ru](https://support.apple.com/ru-ru/guide/ipad/ipad8f1f7a29/ipados) | Поделиться | Показать больше | На экран «Домой» | Открыть как веб‑приложение | Добавить |
| fr | [fr-fr](https://support.apple.com/fr-fr/guide/ipad/ipad8f1f7a29/ipados) | Partager | En voir plus | Sur l’écran d’accueil | Ouvrir comme app web | Ajouter |
| pt-BR | [pt-br](https://support.apple.com/pt-br/guide/ipad/ipad8f1f7a29/ipados) | Compartilhar | Ver Mais | Adicionar à Tela de Início | Abrir como app web | Adicionar |
| de | [de-de](https://support.apple.com/de-de/guide/ipad/ipad8f1f7a29/ipados) | Teilen | Mehr anzeigen | Zum Home-Bildschirm | Als Web-App öffnen | Hinzufügen |
| ja | [ja-jp](https://support.apple.com/ja-jp/guide/ipad/ipad8f1f7a29/ipados) | 共有 | 表示を増やす | ホーム画面に追加 | ウェブアプリとして開く | 追加 |
| pl | [pl-pl](https://support.apple.com/pl-pl/guide/ipad/ipad8f1f7a29/ipados) | Udostępnij | Pokaż więcej | Do ekranu głównego | Otwórz jako aplikację www | Dodaj |
| ko | [ko-kr](https://support.apple.com/ko-kr/guide/ipad/ipad8f1f7a29/ipados) | 공유 | 더 보기 | 홈 화면에 추가 | 웹 앱으로 열기 | 추가 |
| tr | [tr-tr](https://support.apple.com/tr-tr/guide/ipad/ipad8f1f7a29/ipados) | Paylaş | Daha Fazla | Ana Ekrana Ekle | Web Uygulaması Olarak Aç | Ekle |
| uk | [uk-ua](https://support.apple.com/uk-ua/guide/ipad/ipad8f1f7a29/ipados) | Поширити | Переглянути ще | На Початковий екран | Відкрити як вебпрограму | Додати |
| it | [it-it](https://support.apple.com/it-it/guide/ipad/ipad8f1f7a29/ipados) | Condividi | Visualizza altro | Aggiungi alla schermata Home | Apri come app web | Aggiungi |
| id | [id-id](https://support.apple.com/id-id/guide/ipad/ipad8f1f7a29/ipados) | Bagikan | Lihat Lainnya | Tambah ke Layar Utama | Buka sebagai App Web | Tambah |
| hi | [hi-in](https://support.apple.com/hi-in/guide/ipad/ipad8f1f7a29/ipados) | शेयर करें | और देखें | होम स्क्रीन पर जोड़ें | वेब ऐप के रूप में खोलें | जोड़ें |
| ar | [ar-sa](https://support.apple.com/ar-sa/guide/ipad/ipad8f1f7a29/ipados) | مشاركة | عرض المزيد | إضافة إلى الصفحة الرئيسية | فتح كتطبيق ويب | إضافة |

## TestFlight and App Store

| Pack | Get | Accept | TestFlight Install | Update | Open | App Store Install |
| --- | --- | --- | --- | --- | --- | --- |
| es | OBTENER | Aceptar | Instalar | Actualizar | Abrir | Instalar |
| vi | NHẬN | Chấp nhận | Cài đặt | Cập nhật | Mở | Cài đặt |
| zh-Hans | 获取 | 接受 | 安装 | 更新 | 打开 | 安装 |
| zh-Hant | 取得 | 接受 | 安裝 | 更新 | 打開 | 安裝 |
| th | รับ | ตอบรับ | ติดตั้ง | อัปเดต | เปิด | ติดตั้ง |
| ru | ЗАГРУЗИТЬ | Принять | Установить | Обновить | Открыть | Установить |
| fr | OBTENIR | Accepter | Installer | Mettre à jour | Ouvrir | Installer |
| pt-BR | OBTER | Aceitar | Instalar | Atualizar | Abrir | Instalar |
| de | LADEN | Akzeptieren | Installieren | Aktualisieren | Öffnen | Installieren |
| ja | 入手 | 同意する | インストール | アップデート | 開く | インストール |
| pl | POBIERZ | Przyjmij | Zainstaluj | Uaktualnij | Otwórz | Instaluj |
| ko | 받기 | 수락 | 설치 | 업데이트 | 열기 | 설치 |
| tr | İNDİR | Kabul Et | Yükle | Güncelle | Aç | Yükle |
| uk | ОТРИМАТИ | Прийняти | Інсталювати | Оновити | Відкрити | Інсталювати |
| it | OTTIENI | Accetta | Installa | Aggiorna | Apri | Installa |
| id | DAPATKAN | Terima | Instal | Perbarui | Buka | Instal |
| hi | डाउनलोड | स्वीकार करें | इंस्टॉल करें | अपडेट करें | खोलें | इंस्टॉल करें |
| ar | تنزيل | موافقة | تثبيت | تحديث | فتح | تثبيت |

## Control Center, AirPlay, and external displays

| Pack | Control Center | Add a Control | Screen Mirroring | Stop Mirroring | Move to Display | Move to iPad |
| --- | --- | --- | --- | --- | --- | --- |
| es | Centro de control | Añadir un control | Duplicar pantalla | Detener duplicación | Trasladar a pantalla | Trasladar al iPad |
| vi | Trung tâm điều khiển | Thêm một điều khiển | Phản chiếu màn hình | Dừng phản chiếu | Chuyển sang màn hình | Chuyển sang iPad |
| zh-Hans | 控制中心 | 添加控制 | 屏幕镜像 | 停止镜像 | 移至显示屏 | 移至iPad |
| zh-Hant | 控制中心 | 加入控制項目 | 螢幕鏡像輸出 | 停止鏡像輸出 | 移到顯示器 | 移到iPad |
| th | ศูนย์ควบคุม | เพิ่มตัวควบคุม | การสะท้อนภาพหน้าจอ | หยุดสะท้อนภาพ | ย้ายไปยังจอภาพ | ย้ายไปที่ iPad |
| ru | Пункт управления | Добавить элемент управления | Повтор экрана | Остановить повтор | Переместить на дисплей | Переместить на iPad |
| fr | Centre de contrôle | Ajouter une commande | Recopie de l’écran | Ne plus recopier | Déplacer vers un moniteur | Déplacer vers l’iPad |
| pt-BR | Central de Controle | Adicionar um Controle | Espelhamento de Tela | Parar Espelhamento | Mover para Tela | Mover para iPad |
| de | Kontrollzentrum | Steuerelement hinzufügen | Bildschirmsynchronisierung | Synchronisierung stoppen | Auf Display bewegen | Auf iPad bewegen |
| ja | コントロールセンター | コントロールを追加 | 画面ミラーリング | ミラーリングを停止 | ディスプレイに移動 | iPadに移動 |
| pl | Centrum sterowania | Dodaj narzędzie | Klonowanie ekranu | Zakończ klonowanie | Przenieś na ekran | Przenieś na iPada |
| ko | 제어 센터 | 제어 항목 추가 | 화면 미러링 | 미러링 중단 | 디스플레이로 이동 | iPad로 이동 |
| tr | Denetim Merkezi | Denetim Ekle | Ekran Yansıtma | Yansıtmayı Durdur | Görüntülemek İçin Taşı | iPad’e Taşı |
| uk | Центр керування | Додати елемент керування | Відеодублювання | Спинити дублювання | Перенести на дисплей | Перемістити на iPad |
| it | Centro di Controllo | Aggiungi un controllo | Duplica schermo | Interrompi duplicazione | Sposta sullo schermo | Sposta su iPad |
| id | Pusat Kontrol | Tambahkan Kontrol | Pencerminan Layar | Hentikan Pencerminan | Pindahkan ke Layar | Pindahkan ke iPad |
| hi | कंट्रोल सेंटर | कंट्रोल जोड़ें | स्क्रीन मिररिंग | मिररिंग बंद करें | डिस्प्ले पर मूव करें | iPad पर मूव करें |
| ar | مركز التحكم | إضافة عنصر تحكم | محاكاة الشاشة | إيقاف المحاكاة | نقل إلى الشاشة | نقل إلى iPad |

## macOS

| Pack | Screen Mirroring | Stop | Add to Dock | Allow | Applications | Downloads |
| --- | --- | --- | --- | --- | --- | --- |
| es | Duplicar pantalla | Detener | Añadir al Dock | Permitir | Aplicaciones | Descargas |
| vi | Phản chiếu màn hình | Dừng | Thêm vào Dock | Cho phép | Ứng dụng | Tải về |
| zh-Hans | 屏幕镜像 | 停止 | 添加到程序坞 | 允许 | 应用程序 | 下载 |
| zh-Hant | 螢幕鏡像輸出 | 停止 | 加入Dock中 | 允許 | 應用程式 | 下載項目 |
| th | การสะท้อนภาพหน้าจอ | หยุด | เพิ่มไปยัง Dock | อนุญาต | แอปพลิเคชัน | รายการดาวน์โหลด |
| ru | Повтор экрана | Остановить | Добавить в Dock | Разрешить | Программы | Загрузки |
| fr | Recopie de l’écran | Arrêter | Ajouter au Dock | Autoriser | Applications | Téléchargements |
| pt-BR | Espelhamento de Tela | Parar | Adicionar ao Dock | Permitir | Aplicativos | Downloads |
| de | Bildschirmsynchronisierung | Stoppen | Zum Dock hinzufügen | Erlauben | Programme | Downloads |
| ja | 画面ミラーリング | 停止 | Dockに追加 | 許可 | アプリケーション | ダウンロード |
| pl | Klonowanie ekranu | Stop | Dodaj do Docka | Pozwól | Aplikacje | Pobrane rzeczy |
| ko | 화면 미러링 | 중단 | Dock에 추가 | 허용 | 응용 프로그램 | 다운로드 |
| tr | Ekran Yansıtma | Durdur | Dock’a Ekle | İzin Ver | Uygulamalar | İndirilenler |
| uk | Відеодублювання | Зупинити | Додати в Dock | Дозволити | Програми | Викачане |
| it | Duplica schermo | Interrompi | Aggiungi al Dock | Consenti | Applicazioni | Download |
| id | Cerminan Layar | Hentikan | Tambahkan ke Dock | Izinkan | Aplikasi | Unduhan |
| hi | स्क्रीन मिररिंग | रोकें | Dock में जोड़ें | अनुमति दें | ऐप्लिकेशन | डाउनलोड |
| ar | محاكاة الشاشة | إيقاف | الإضافة إلى شريط الأيقونات | السماح | التطبيقات | التنزيلات |

## Limits and variants

- Where the two Simulator releases differ, the table uses 27.2. The 26.5 alternatives are Webアプリとして開く in Japanese and 移至显示器 in Simplified Chinese. Screen and language context also matter. Russian Home Screen uses the shorter Safari wording confirmed by the iPad guide. Simplified Chinese uses 分享 on the iPad guide and 共享 in the iPhone page menu. Arabic Home Screen follows the matching ShareSheet and SafariServices labels on both runtimes. The online Arabic iPad guide uses الشاشة instead of الصفحة.
- The Hindi iPad article uses a short, ambiguous label for the optional View More action. The guide keeps a Hindi explanation and the exact English caption. Reported labels omit discretionary hyphens. App Store capitals reflect the source resources.
- Indonesian uses different mirroring labels on iPhone and Mac. Keep the game’s `Screen Mirroring on a computer` key in sync with both Mac website instructions.
