# Android installation guide controls checked against Android 16 and Samsung

## Scope and verification

The table covers all 180 Android 16 screenshots under `download/android/steps/16/<tag>/`. The [capture script](../../../tools/i18n/android-shots.mjs) uses a Pixel 6 emulator with the Google APIs image. Inspect both crops of menuApps, including the search bar. Use each folder’s layout.json for frame coordinates. The examples show Download Manager for the Files route and Chrome for the manual route. The permission prompt names the actual source app.

The stock and Samsung guide paths come from `download/android/guide.js` and `download/android/index.html`. Control wording lives in `i18n/locales/<tag>/guide-android.json` and `guide-permissions.json`. English labels and source keys are unchanged. `src/site/guide-localize.js` reads the actual localized controls for Samsung My Files and the stock installer. It applies the current choice to the shared steps, the Settings picker, and Samsung illustration. The Samsung-specific text and Fire-only steps stay separate.

## Screenshot labels

These are the actual control names. The search and Apps columns use menuApps.png, the next two columns use menuSpecial.png and menuInstall.png, and the switch text occurs in both settings.png and menuSettings.png. Every menuSource.png shows Chrome. The final four columns use files.png, prompt.png, install.png, and installed.png.

| Language | Search | Apps | Special app access | Install unknown apps | Allow from this source | Downloads | Settings | Install | Open |
|---|---|---|---|---|---|---|---|---|---|
| ar | البحث في "الإعدادات" | التطبيقات | أذونات خاصة للتطبيقات | تثبيت التطبيقات غير المعروفة | السماح بتثبيت تطبيقات من هذا المصدر | عمليات التنزيل | الإعدادات | تثبيت | فتح |
| de | In Einstellungen suchen | Apps | Spezieller App-Zugriff | Installieren unbekannter Apps | Dieser Quelle vertrauen | Downloads | Einstellungen | Installieren | Öffnen |
| es | Buscar en Configuración | Apps | Acceso especial de apps | Instalar apps desconocidas | Confiar en esta fuente | Descargas | Configuración | Instalar | Abrir |
| fr | Rechercher dans les paramètres | Applications | Accès spéciaux des applis | Installation d'applis inconnues | Autoriser depuis cette source | Téléchargements | Paramètres | Installer | Ouvrir |
| hi | सेटिंग में खोजें | ऐप्लिकेशन | ऐप्लिकेशन के पास खास ऐक्सेस | अनजान ऐप्लिकेशन इंस्टॉल करने की अनुमति | इस सोर्स से अनुमति दें | डाउनलोड | सेटिंग | इंस्टॉल करें | खोलें |
| id | Telusuri Setelan | Aplikasi | Akses aplikasi khusus | Instal aplikasi tidak dikenal | Izinkan dari sumber ini | Download | Setelan | Instal | Buka |
| it | Cerca in Impostazioni | App | Accesso speciale per le app | Installa app sconosciute | Consenti da questa origine | Download | Impostazioni | Installa | Apri |
| ja | 設定を検索 | アプリ | 特別なアプリアクセス | 不明なアプリのインストール | この提供元のアプリを許可 | ダウンロード | 設定 | インストール | 開く |
| ko | 설정 검색 | 앱 | 특수 앱 액세스 | 알 수 없는 앱 설치 | 이 소스에서 가져온 앱 설치 허용 | 다운로드 | 설정 | 설치 | 열기 |
| pl | Wyszukaj w Ustawieniach | Aplikacje | Aplikacje ze specjalnym dostępem | Instalowanie nieznanych aplikacji | Zezwalaj z tego źródła | Pobrane | Ustawienia | Zainstaluj | Otwórz |
| pt-BR | Pesquisar nas configurações | Apps | Acesso especial para apps | Instalar apps desconhecidos | Permitir desta fonte | Downloads | Configurações | Instalar | Abrir |
| ru | Поиск настроек | Приложения | Специальный доступ | Установка неизвестных приложений | Разрешить установку из этого источника | Скачанные | Настройки | Установить | Открыть |
| th | ค้นหาการตั้งค่า | แอป | สิทธิ์เข้าถึงพิเศษของแอป | ติดตั้งแอปที่ไม่รู้จัก | อนุญาตการติดตั้งจากแหล่งที่มานี้ | ดาวน์โหลด | การตั้งค่า | ติดตั้ง | เปิด |
| tr | Ayarlar'da ara | Uygulamalar | Özel uygulama erişimi | Bilinmeyen uygulamaları yükleme | Bu kaynaktan izin ver | İndirilenler | Ayarlar | Yükle | Aç |
| uk | Шукати в налаштуваннях | Додатки | Спеціальний доступ | Встановлювати невідомі додатки | Дозволити з цього джерела | Завантаження | Налаштування | Установити | Відкрити |
| vi | Tìm chế độ cài đặt | Ứng dụng | Quyền truy cập đặc biệt | Cài ứng dụng không rõ nguồn | Cho phép từ nguồn này | Tệp đã tải xuống | Cài đặt | Cài đặt | Mở |
| zh-Hans | 搜索设置 | 应用 | 特殊应用权限 | 安装未知应用 | 允许从此来源安装应用 | 下载 | 设置 | 安装 | 打开 |
| zh-Hant | 搜尋設定 | 應用程式 | 特殊應用程式存取權 | 安裝不明應用程式 | 允許這個來源的應用程式 | 下載項目 | 設定 | 安裝 | 開啟 |

## Android Open Source Project references

Checked the official `android-16.0.0_r1` release tag for all 18 locales. The links below open the English resource files. To see translations, replace `values` in each URL with the appropriate resource directory. Spanish uses `values-es-rUS`, Simplified Chinese uses `values-zh-rCN`, Traditional uses `values-zh-rTW`, Indonesian uses `values-in`, and Brazilian Portuguese uses `values-pt-rBR` except DownloadProvider where the files are under `values-pt`. Other languages use `values-<tag>`.

- [Settings](https://android.googlesource.com/platform/packages/apps/Settings/+/refs/tags/android-16.0.0_r1/res/values/strings.xml) uses settings_label, homepage_search, apps_dashboard_title, special_access, external_source_switch_title, firmware_version, build_number and storage_settings.
- [Phone settings](https://android.googlesource.com/platform/packages/apps/Settings/+/refs/tags/android-16.0.0_r1/res-product/values/strings.xml) uses about_settings with product default. Tablet and emulator variants have distinct names.
- [SettingsLib](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-16.0.0_r1/packages/SettingsLib/res/values/strings.xml) uses install_other_apps and development_settings_title.
- [PackageInstaller](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-16.0.0_r1/packages/PackageInstaller/res/values/strings.xml) uses external_sources_settings, install, launch and update.
- [DocumentsUI](https://android.googlesource.com/platform/packages/apps/DocumentsUI/+/refs/tags/android-16.0.0_r1/res/values/strings.xml) aliases app_label and launcher_label to files_label. The default file manager uses the English brand “Files” in Hindi, Thai, Vietnamese and Traditional Chinese.
- [DownloadProvider](https://android.googlesource.com/platform/packages/providers/DownloadProvider/+/refs/tags/android-16.0.0_r1/res/values/strings.xml) supplies root_downloads for the category in files.png. A near-identical name in DocumentsUI (downloads_label) differs for Polish, Russian and Traditional Chinese. The screenshot matches root_downloads.

The following extra controls were checked against AOSP resources. They are outside the captured API 36 path.

| Language | Files | Update | About phone | Android version | Build number | Developer options | Storage |
|---|---|---|---|---|---|---|---|
| ar | الملفات | تحديث | لمحة عن الهاتف | إصدار Android | رقم الإصدار | خيارات المطورين | التخزين |
| de | Dateien | Aktualisieren | Über das Telefon | Android-Version | Build-Nummer | Entwickleroptionen | Speicher |
| es | Archivos | Actualizar | Acerca del teléfono | Versión de Android | Número de compilación | Opciones para desarrolladores | Almacenamiento |
| fr | Fichiers | Mettre à jour | À propos du téléphone | Version d'Android | Numéro de build | Options pour les développeurs | Stockage |
| hi | Files | अपडेट करें | फ़ोन के बारे में जानकारी | Android वर्शन | बिल्‍ड नंबर | डेवलपर के लिए सेटिंग और टूल | स्टोरेज |
| id | File | Update | Tentang ponsel | Versi Android | Nomor build | Opsi developer | Penyimpanan |
| it | File | Aggiorna | Informazioni sullo smartphone | Versione Android | Numero build | Opzioni sviluppatore | Spazio di archiviazione |
| ja | ファイル | 更新 | デバイス情報 | Android バージョン | ビルド番号 | 開発者向けオプション | ストレージ |
| ko | 파일 | 업데이트 | 휴대전화 정보 | Android 버전 | 빌드 번호 | 개발자 옵션 | 저장용량 |
| pl | Pliki | Aktualizuj | Informacje o telefonie | Wersja Androida | Numer kompilacji | Opcje programisty | Pamięć wewnętrzna |
| pt-BR | Arquivos | Atualizar | Sobre o dispositivo | Versão do Android | Número da versão | Opções do desenvolvedor | Armazenamento |
| ru | Файлы | Обновить | О телефоне | Версия Android | Номер сборки | Для разработчиков | Хранилище |
| th | Files | อัปเดต | เกี่ยวกับโทรศัพท์ | เวอร์ชันของ Android | หมายเลขบิลด์ | ตัวเลือกสำหรับนักพัฒนาแอป | พื้นที่เก็บข้อมูล |
| tr | Dosyalar | Güncelle | Telefon hakkında | Android sürümü | Derleme numarası | Geliştirici seçenekleri | Depolama |
| uk | Файли | Оновити | Про телефон | Версія Android | Номер складання | Параметри розробника | Сховище |
| vi | Files | Cập nhật | Giới thiệu về điện thoại | Phiên bản Android | Số bản dựng | Tuỳ chọn cho nhà phát triển | Bộ nhớ |
| zh-Hans | 文件 | 更新 | 关于本机 | Android 版本 | Build 号 | 开发者选项 | 存储空间 |
| zh-Hant | Files | 更新 | 關於手機 | Android 版本 | 版本號碼 | 開發人員選項 | 儲存空間 |

## Official Samsung references

The protection column cites the local Samsung support route for Settings, Security and privacy, and Auto Blocker. The Files column cites the localized My Files instructions where available. In Hindi and Korean these confirm the app name and downloads concept, without a complete sequence of button names. The folder name in the table is the current guide’s Samsung label. A dash means no localized Samsung folder label was verified and the existing wording remains. Samsung support itself cautions that software versions and devices vary. In Arabic I used the explicit step 2 wording, since the introduction names downloads more generally. I used native Cyrillic А in Russian.

| Language | Protection instructions | Files instructions | My Files → Downloads |
|---|---|---|---|
| ar | [Samsung](https://www.samsung.com/levant_ar/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/) | [My Files](https://www.samsung.com/levant_ar/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | ملفاتي → ملفات التنزيل |
| de | [Samsung](https://www.samsung.com/de/support/mobile-devices/schutze-dein-galaxy-gerat-mit-der-neuen-automatischen-sperrfunktion/) | [My Files](https://www.samsung.com/de/support/mobile-devices/so-findest-und-verwaltest-du-dateien-auf-deinem-samsung-galaxy-gerat/) | Eigene Dateien → Downloads |
| es | [Samsung](https://www.samsung.com/es/support/mobile-devices/protege-tu-dispositivo-galaxy-con-la-nueva-funcion-auto-blocker/) | [My Files](https://www.samsung.com/es/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | Mis archivos → Descargas |
| fr | [Samsung](https://www.samsung.com/fr/support/mobile-devices/proteger-votre-appareil-mobile-samsung-galaxy-avec-le-bloqueur-automatique-de-samsung/) | — | Mes fichiers → Téléchargements |
| hi | [Samsung](https://www.samsung.com/in/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature-hindi/) | [My Files](https://www.samsung.com/in/support/mobile-devices/how-to-manage-files-on-your-galaxy-phone-hindi/) | मेरी फ़ाइलें → डाउनलोड |
| id | [Samsung](https://www.samsung.com/id/support/mobile-devices/lindungi-perangkat-galaxy-anda-dengan-fitur-pemblokir-otomatis-baru/) | [My Files](https://www.samsung.com/id/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | File Saya → Unduhan |
| it | [Samsung](https://www.samsung.com/it/support/mobile-devices/come-proteggere-il-dispositivo-galaxy-con-la-nuova-funzione-blocco-automatico/) | [My Files](https://www.samsung.com/it/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | Archivio → Download |
| ja | [Samsung](https://www.samsung.com/jp/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/) | [My Files](https://www.samsung.com/jp/support/mobile-devices/where-to-save-downloaded-files-for-galaxy/) | マイファイル → ダウンロード |
| ko | [Samsung](https://www.samsungsvc.co.kr/solution/1711930) | [My Files](https://www.samsungsvc.co.kr/solution/164886) | 내 파일 → 다운로드 |
| pl | [Samsung](https://www.samsung.com/pl/support/mobile-devices/zabezpiecz-swoje-urzadzenie-galaxy-za-pomoca-nowej-funkcji-automatycznej-blokady/) | [My Files](https://www.samsung.com/pl/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | Moje pliki → Pobrane |
| pt-BR | [Samsung](https://www.samsung.com/br/support/mobile-devices/proteja-seu-dispositivo-galaxy-com-a-nova-funcao-auto-blocker/) | [My Files](https://www.samsung.com/br/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | Meus Arquivos → Downloads |
| ru | [Samsung](https://www.samsung.com/ru/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/) | [My Files](https://www.samsung.com/ru/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | Мои файлы → Загрузки |
| th | [Samsung](https://www.samsung.com/th/support/mobile-devices/samsung-galaxy-device-slow-down-freeze-or-display-ads-after-installing-third-party-apps/) | [My Files](https://www.samsung.com/th/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | ไฟล์ส่วนตัว → รายการ ดาวน์โหลด |
| tr | [Samsung](https://www.samsung.com/tr/support/mobile-devices/galaxy-cihazinizi-yeni-otomatik-engelleyici-ozelligi-ile-koruyun/) | [My Files](https://www.samsung.com/tr/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | Dosyalarım → İndirilenler |
| uk | [Samsung](https://www.samsung.com/ua/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/) | [My Files](https://www.samsung.com/ua/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | Мої файли → Завантаження |
| vi | [Samsung](https://www.samsung.com/vn/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/) | [My Files](https://www.samsung.com/vn/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | File của bạn → Lượt tải về |
| zh-Hans | [Samsung](https://www.samsung.com.cn/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/) | [My Files](https://www.samsung.com.cn/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | 我的文件 → 下载列表 |
| zh-Hant | [Samsung](https://www.samsung.com/tw/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/) | [My Files](https://www.samsung.com/tw/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/) | 我的檔案 → 下載內容 |

## Casting to a TV

Checked in December 2026 for the [Android steps](../../research/play-on-tv-android.md#what-players-tap). From the translated resources of [SystemUI](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android17-qpr2-release/packages/SystemUI/res/values/strings.xml) in `android17-qpr2-release` (Android 14: `android14-qpr3-release`). These are the words of a Pixel and of phones close to it. Other makers use their own. Not checked on a phone.

| Language | Cast (Android 15 to 17) | Before that | Cast entire screen | Stop casting | Mirror (cable) |
|---|---|---|---|---|---|
| en | Cast | Screen Cast | Cast entire screen | Stop casting | Mirror |
| ar | البث | بث الشاشة | بث محتوى الشاشة بالكامل | إيقاف البث | النسخ المطابق |
| de | Streamen | Bildschirm übertragen | Gesamten Bildschirm streamen | Streamen beenden | Spiegeln |
| es (Spain) | Enviar | Enviar pantalla | Enviar toda la pantalla | Dejar de enviar contenido | Proyectar |
| es (Latin America) | Transmitir | Transmisión de pantalla | Transmitir pantalla entera | Detener transmisión | Duplicar |
| fr (France) | Caster | Diffusion écran | Caster tout l'écran | Arrêter de caster | Dupliquer |
| fr (Canada) | Diffuser | Diffusion de l'écran | Diffuser l'intégralité de l'écran | Arrêter la diffusion | Dupliquer |
| hi | कास्ट करें | स्क्रीन कास्ट | पूरी स्क्रीन को कास्ट करें | कास्ट करना बंद करें | डिसप्ले मिरर करें |
| id | Transmisi | Transmisi Layar | Transmisikan seluruh layar | Hentikan transmisi | Cerminkan |
| it | Trasmetti | Trasmissione schermo | Trasmetti schermo intero | Interrompi trasmissione | Mirroring |
| ja | キャスト | 画面のキャスト | 画面全体をキャスト | キャストを停止 | ミラーリング |
| ko | Cast | 화면 전송 | 전체 화면 전송 | 캐스팅 중지 | 미러링 |
| pl | Przesyłanie | Przesyłanie ekranu | Przesyłanie całego ekranu | Zatrzymaj przesyłanie | Odbicie lustrzane |
| pt-BR | Transmissão | Transmissão de tela | Transmitir tela inteira | Interromper transmissão | Espelhar |
| ru | Трансляция | Трансляция экрана | Весь экран | Остановить трансляцию | Дублировать |
| th | แคสต์ | การแคสต์หน้าจอ | แคสต์ทั้งหน้าจอ | หยุดแคสต์ | มิเรอร์ |
| tr | Yayınla | Ekran Yayını | Tüm ekranı yayınla | Yayını durdur | Ayna |
| uk | Трансляція | Трансляція екрана | Транслювати весь екран | Припинити трансляцію | Дублювати |
| vi | Truyền | Truyền màn hình | Truyền toàn bộ màn hình | Dừng truyền | Phản chiếu |
| zh-Hans | 投放 | 屏幕投放 | 投放整个屏幕 | 停止投屏 | 镜像 |
| zh-Hant (Taiwan) | 投放 | 螢幕投放 | 投放整個畫面 | 停止投放 | 鏡像 |

- **Smart View** is the same on Samsung's own pages in every language that could be read. Hindi, Indonesian, and Simplified Chinese could not be, and Korean pages also write 스마트 뷰.
- **Spanish and French** have two words each, by region.
- Android 14 and later ask what to cast and start on one app, which is why the steps name **Cast entire screen**.
- Google Home's own labels (Cast my screen) are not in Android's resources. Google serves its help page in English for several languages.

## Limitations

- The photos do not establish the exact terms on an international retail Pixel with proprietary Google components or patches, Google Play Protect, the new developer-verification flow, Android versions other than 16, or stock app replacements. Google’s [Pixel help](https://support.google.com/pixelphone/answer/7391672) is useful for the flow. Directly observed UI and tagged Android resources take precedence for matching the examples.
- There is no language-specific One UI device set in this audit. The Samsung article links cover the specified controls only. The legacy Galaxy paths, the label for unknown installation sources on each One UI generation, and developer settings on non-Pixel devices remain unverified. Other OEMs including Huawei, Xiaomi, OPPO, OnePlus, vivo, Fire, and regional Android forks have different menus and are not validated by the Android 16 captures.
- The same site pack covers multiple regions within a language. For example the stock Spanish examples are es-US. The Samsung reference in Spanish is the Spain support article. The guide retains the original English reference line independently.
- The app selection example is deliberately illustrative. Use the name in the actual alert instead of assuming every system reports Chrome or Files.

## Validation

- 756 stock controls and references matched across all 18 locale catalogs, including every matching control in the Pixel file, permission, manual settings, search, install, and troubleshooting instructions. English fallbacks, placeholders and markup were validated by `node tools/i18n/download-guide-check.mjs`. The separate scratch build compiled without conflicting translations.
- Local loopback Chromium switched Pixel → Samsung → Pixel and entered the manual menu for all 18 languages plus English at 390 px. Spanish, Vietnamese, and Arabic also passed at 820 and 1366 px. The mocked file metadata was for local tests only. The tests exercised state changes and English reference lines. No script, console or horizontal overflow failures. No physical device tests or production operations.
- The test output images include mocked file version 1.2.3 and mock size, while the original example screenshot shows the example APK file. They are internal QA references.
- Additional legacy differences warrant future device-specific testing. [Samsung France’s software page](https://www.samsung.com/fr/support/software-updates/) refers to “Installation applis inconnues” under biometrics. [Korean S9 support](https://www.samsungsvc.co.kr/solution/23445) shows “출처를 알 수 없는 앱 설치”. These were not treated as universal One UI 8 labels or substituted for API 36 stock wording.
