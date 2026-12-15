using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class AnalyticsDepth : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "back",
                table: "analytics_visits",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "channel",
                table: "analytics_visits",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "country",
                table: "analytics_visits",
                type: "character varying(2)",
                maxLength: 2,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "source",
                table: "analytics_visits",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            // Which country a time zone is in (the tz database's zone.tab, with the older names browsers still report:
            // Chrome says Asia/Calcutta for all of India). Every name is kept whether or not this Postgres knows it (a
            // Linux server's own zone list leaves the older names out); "known" marks the ones it can turn into a local time.
            migrationBuilder.Sql("""
                CREATE TABLE analytics_zones (tz text PRIMARY KEY, country varchar(2) NOT NULL, known boolean NOT NULL DEFAULT false);
                INSERT INTO analytics_zones (tz, country)
                SELECT x.tz, x.country FROM (VALUES
                  ('Africa/Abidjan', 'CI'), ('Africa/Accra', 'GH'), ('Africa/Addis_Ababa', 'ET'), ('Africa/Algiers', 'DZ'), ('Africa/Asmara', 'ER'),
                  ('Africa/Asmera', 'ER'), ('Africa/Bamako', 'ML'), ('Africa/Bangui', 'CF'), ('Africa/Banjul', 'GM'), ('Africa/Bissau', 'GW'),
                  ('Africa/Blantyre', 'MW'), ('Africa/Brazzaville', 'CG'), ('Africa/Bujumbura', 'BI'), ('Africa/Cairo', 'EG'), ('Africa/Casablanca', 'MA'),
                  ('Africa/Ceuta', 'ES'), ('Africa/Conakry', 'GN'), ('Africa/Dakar', 'SN'), ('Africa/Dar_es_Salaam', 'TZ'), ('Africa/Djibouti', 'DJ'),
                  ('Africa/Douala', 'CM'), ('Africa/El_Aaiun', 'EH'), ('Africa/Freetown', 'SL'), ('Africa/Gaborone', 'BW'), ('Africa/Harare', 'ZW'),
                  ('Africa/Johannesburg', 'ZA'), ('Africa/Juba', 'SS'), ('Africa/Kampala', 'UG'), ('Africa/Khartoum', 'SD'), ('Africa/Kigali', 'RW'),
                  ('Africa/Kinshasa', 'CD'), ('Africa/Lagos', 'NG'), ('Africa/Libreville', 'GA'), ('Africa/Lome', 'TG'), ('Africa/Luanda', 'AO'),
                  ('Africa/Lubumbashi', 'CD'), ('Africa/Lusaka', 'ZM'), ('Africa/Malabo', 'GQ'), ('Africa/Maputo', 'MZ'), ('Africa/Maseru', 'LS'),
                  ('Africa/Mbabane', 'SZ'), ('Africa/Mogadishu', 'SO'), ('Africa/Monrovia', 'LR'), ('Africa/Nairobi', 'KE'), ('Africa/Ndjamena', 'TD'),
                  ('Africa/Niamey', 'NE'), ('Africa/Nouakchott', 'MR'), ('Africa/Ouagadougou', 'BF'), ('Africa/Porto-Novo', 'BJ'), ('Africa/Sao_Tome', 'ST'),
                  ('Africa/Tripoli', 'LY'), ('Africa/Tunis', 'TN'), ('Africa/Windhoek', 'NA'), ('America/Adak', 'US'), ('America/Anchorage', 'US'),
                  ('America/Anguilla', 'AI'), ('America/Antigua', 'AG'), ('America/Araguaina', 'BR'), ('America/Argentina/Buenos_Aires', 'AR'), ('America/Argentina/Catamarca', 'AR'),
                  ('America/Argentina/Cordoba', 'AR'), ('America/Argentina/Jujuy', 'AR'), ('America/Argentina/La_Rioja', 'AR'), ('America/Argentina/Mendoza', 'AR'), ('America/Argentina/Rio_Gallegos', 'AR'),
                  ('America/Argentina/Salta', 'AR'), ('America/Argentina/San_Juan', 'AR'), ('America/Argentina/San_Luis', 'AR'), ('America/Argentina/Tucuman', 'AR'), ('America/Argentina/Ushuaia', 'AR'),
                  ('America/Aruba', 'AW'), ('America/Asuncion', 'PY'), ('America/Atikokan', 'CA'), ('America/Atka', 'US'), ('America/Bahia', 'BR'),
                  ('America/Bahia_Banderas', 'MX'), ('America/Barbados', 'BB'), ('America/Belem', 'BR'), ('America/Belize', 'BZ'), ('America/Blanc-Sablon', 'CA'),
                  ('America/Boa_Vista', 'BR'), ('America/Bogota', 'CO'), ('America/Boise', 'US'), ('America/Buenos_Aires', 'AR'), ('America/Cambridge_Bay', 'CA'),
                  ('America/Campo_Grande', 'BR'), ('America/Cancun', 'MX'), ('America/Caracas', 'VE'), ('America/Catamarca', 'AR'), ('America/Cayenne', 'GF'),
                  ('America/Cayman', 'KY'), ('America/Chicago', 'US'), ('America/Chihuahua', 'MX'), ('America/Ciudad_Juarez', 'MX'), ('America/Coral_Harbour', 'CA'),
                  ('America/Cordoba', 'AR'), ('America/Costa_Rica', 'CR'), ('America/Coyhaique', 'CL'), ('America/Creston', 'CA'), ('America/Cuiaba', 'BR'),
                  ('America/Curacao', 'CW'), ('America/Danmarkshavn', 'GL'), ('America/Dawson', 'CA'), ('America/Dawson_Creek', 'CA'), ('America/Denver', 'US'),
                  ('America/Detroit', 'US'), ('America/Dominica', 'DM'), ('America/Edmonton', 'CA'), ('America/Eirunepe', 'BR'), ('America/El_Salvador', 'SV'),
                  ('America/Ensenada', 'MX'), ('America/Fort_Nelson', 'CA'), ('America/Fort_Wayne', 'US'), ('America/Fortaleza', 'BR'), ('America/Glace_Bay', 'CA'),
                  ('America/Godthab', 'GL'), ('America/Goose_Bay', 'CA'), ('America/Grand_Turk', 'TC'), ('America/Grenada', 'GD'), ('America/Guadeloupe', 'GP'),
                  ('America/Guatemala', 'GT'), ('America/Guayaquil', 'EC'), ('America/Guyana', 'GY'), ('America/Halifax', 'CA'), ('America/Havana', 'CU'),
                  ('America/Hermosillo', 'MX'), ('America/Indiana/Indianapolis', 'US'), ('America/Indiana/Knox', 'US'), ('America/Indiana/Marengo', 'US'), ('America/Indiana/Petersburg', 'US'),
                  ('America/Indiana/Tell_City', 'US'), ('America/Indiana/Vevay', 'US'), ('America/Indiana/Vincennes', 'US'), ('America/Indiana/Winamac', 'US'), ('America/Indianapolis', 'US'),
                  ('America/Inuvik', 'CA'), ('America/Iqaluit', 'CA'), ('America/Jamaica', 'JM'), ('America/Jujuy', 'AR'), ('America/Juneau', 'US'),
                  ('America/Kentucky/Louisville', 'US'), ('America/Kentucky/Monticello', 'US'), ('America/Knox_IN', 'US'), ('America/Kralendijk', 'BQ'), ('America/La_Paz', 'BO'),
                  ('America/Lima', 'PE'), ('America/Los_Angeles', 'US'), ('America/Louisville', 'US'), ('America/Lower_Princes', 'SX'), ('America/Maceio', 'BR'),
                  ('America/Managua', 'NI'), ('America/Manaus', 'BR'), ('America/Marigot', 'MF'), ('America/Martinique', 'MQ'), ('America/Matamoros', 'MX'),
                  ('America/Mazatlan', 'MX'), ('America/Mendoza', 'AR'), ('America/Menominee', 'US'), ('America/Merida', 'MX'), ('America/Metlakatla', 'US'),
                  ('America/Mexico_City', 'MX'), ('America/Miquelon', 'PM'), ('America/Moncton', 'CA'), ('America/Monterrey', 'MX'), ('America/Montevideo', 'UY'),
                  ('America/Montreal', 'CA'), ('America/Montserrat', 'MS'), ('America/Nassau', 'BS'), ('America/New_York', 'US'), ('America/Nipigon', 'CA'),
                  ('America/Nome', 'US'), ('America/Noronha', 'BR'), ('America/North_Dakota/Beulah', 'US'), ('America/North_Dakota/Center', 'US'), ('America/North_Dakota/New_Salem', 'US'),
                  ('America/Nuuk', 'GL'), ('America/Ojinaga', 'MX'), ('America/Panama', 'PA'), ('America/Pangnirtung', 'CA'), ('America/Paramaribo', 'SR'),
                  ('America/Phoenix', 'US'), ('America/Port-au-Prince', 'HT'), ('America/Port_of_Spain', 'TT'), ('America/Porto_Velho', 'BR'), ('America/Puerto_Rico', 'PR'),
                  ('America/Punta_Arenas', 'CL'), ('America/Rainy_River', 'CA'), ('America/Rankin_Inlet', 'CA'), ('America/Recife', 'BR'), ('America/Regina', 'CA'),
                  ('America/Resolute', 'CA'), ('America/Rio_Branco', 'BR'), ('America/Rosario', 'AR'), ('America/Santa_Isabel', 'MX'), ('America/Santarem', 'BR'),
                  ('America/Santiago', 'CL'), ('America/Santo_Domingo', 'DO'), ('America/Sao_Paulo', 'BR'), ('America/Scoresbysund', 'GL'), ('America/Shiprock', 'US'),
                  ('America/Sitka', 'US'), ('America/St_Barthelemy', 'BL'), ('America/St_Johns', 'CA'), ('America/St_Kitts', 'KN'), ('America/St_Lucia', 'LC'),
                  ('America/St_Thomas', 'VI'), ('America/St_Vincent', 'VC'), ('America/Swift_Current', 'CA'), ('America/Tegucigalpa', 'HN'), ('America/Thule', 'GL'),
                  ('America/Thunder_Bay', 'CA'), ('America/Tijuana', 'MX'), ('America/Toronto', 'CA'), ('America/Tortola', 'VG'), ('America/Vancouver', 'CA'),
                  ('America/Whitehorse', 'CA'), ('America/Winnipeg', 'CA'), ('America/Yakutat', 'US'), ('America/Yellowknife', 'CA'), ('Antarctica/Casey', 'AQ'),
                  ('Antarctica/Davis', 'AQ'), ('Antarctica/DumontDUrville', 'AQ'), ('Antarctica/Macquarie', 'AU'), ('Antarctica/Mawson', 'AQ'), ('Antarctica/McMurdo', 'AQ'),
                  ('Antarctica/Palmer', 'AQ'), ('Antarctica/Rothera', 'AQ'), ('Antarctica/Syowa', 'AQ'), ('Antarctica/Troll', 'AQ'), ('Antarctica/Vostok', 'AQ'),
                  ('Arctic/Longyearbyen', 'SJ'), ('Asia/Aden', 'YE'), ('Asia/Almaty', 'KZ'), ('Asia/Amman', 'JO'), ('Asia/Anadyr', 'RU'),
                  ('Asia/Aqtau', 'KZ'), ('Asia/Aqtobe', 'KZ'), ('Asia/Ashgabat', 'TM'), ('Asia/Ashkhabad', 'TM'), ('Asia/Atyrau', 'KZ'),
                  ('Asia/Baghdad', 'IQ'), ('Asia/Bahrain', 'BH'), ('Asia/Baku', 'AZ'), ('Asia/Bangkok', 'TH'), ('Asia/Barnaul', 'RU'),
                  ('Asia/Beirut', 'LB'), ('Asia/Bishkek', 'KG'), ('Asia/Brunei', 'BN'), ('Asia/Calcutta', 'IN'), ('Asia/Chita', 'RU'),
                  ('Asia/Chongqing', 'CN'), ('Asia/Chungking', 'CN'), ('Asia/Colombo', 'LK'), ('Asia/Dacca', 'BD'), ('Asia/Damascus', 'SY'),
                  ('Asia/Dhaka', 'BD'), ('Asia/Dili', 'TL'), ('Asia/Dubai', 'AE'), ('Asia/Dushanbe', 'TJ'), ('Asia/Famagusta', 'CY'),
                  ('Asia/Gaza', 'PS'), ('Asia/Harbin', 'CN'), ('Asia/Hebron', 'PS'), ('Asia/Ho_Chi_Minh', 'VN'), ('Asia/Hong_Kong', 'HK'),
                  ('Asia/Hovd', 'MN'), ('Asia/Irkutsk', 'RU'), ('Asia/Istanbul', 'TR'), ('Asia/Jakarta', 'ID'), ('Asia/Jayapura', 'ID'),
                  ('Asia/Jerusalem', 'IL'), ('Asia/Kabul', 'AF'), ('Asia/Kamchatka', 'RU'), ('Asia/Karachi', 'PK'), ('Asia/Kashgar', 'CN'),
                  ('Asia/Kathmandu', 'NP'), ('Asia/Katmandu', 'NP'), ('Asia/Khandyga', 'RU'), ('Asia/Kolkata', 'IN'), ('Asia/Krasnoyarsk', 'RU'),
                  ('Asia/Kuala_Lumpur', 'MY'), ('Asia/Kuching', 'MY'), ('Asia/Kuwait', 'KW'), ('Asia/Macao', 'MO'), ('Asia/Macau', 'MO'),
                  ('Asia/Magadan', 'RU'), ('Asia/Makassar', 'ID'), ('Asia/Manila', 'PH'), ('Asia/Muscat', 'OM'), ('Asia/Nicosia', 'CY'),
                  ('Asia/Novokuznetsk', 'RU'), ('Asia/Novosibirsk', 'RU'), ('Asia/Omsk', 'RU'), ('Asia/Oral', 'KZ'), ('Asia/Phnom_Penh', 'KH'),
                  ('Asia/Pontianak', 'ID'), ('Asia/Pyongyang', 'KP'), ('Asia/Qatar', 'QA'), ('Asia/Qostanay', 'KZ'), ('Asia/Qyzylorda', 'KZ'),
                  ('Asia/Rangoon', 'MM'), ('Asia/Riyadh', 'SA'), ('Asia/Saigon', 'VN'), ('Asia/Sakhalin', 'RU'), ('Asia/Samarkand', 'UZ'),
                  ('Asia/Seoul', 'KR'), ('Asia/Shanghai', 'CN'), ('Asia/Singapore', 'SG'), ('Asia/Srednekolymsk', 'RU'), ('Asia/Taipei', 'TW'),
                  ('Asia/Tashkent', 'UZ'), ('Asia/Tbilisi', 'GE'), ('Asia/Tehran', 'IR'), ('Asia/Tel_Aviv', 'IL'), ('Asia/Thimbu', 'BT'),
                  ('Asia/Thimphu', 'BT'), ('Asia/Tokyo', 'JP'), ('Asia/Tomsk', 'RU'), ('Asia/Ujung_Pandang', 'ID'), ('Asia/Ulaanbaatar', 'MN'),
                  ('Asia/Ulan_Bator', 'MN'), ('Asia/Urumqi', 'CN'), ('Asia/Ust-Nera', 'RU'), ('Asia/Vientiane', 'LA'), ('Asia/Vladivostok', 'RU'),
                  ('Asia/Yakutsk', 'RU'), ('Asia/Yangon', 'MM'), ('Asia/Yekaterinburg', 'RU'), ('Asia/Yerevan', 'AM'), ('Atlantic/Azores', 'PT'),
                  ('Atlantic/Bermuda', 'BM'), ('Atlantic/Canary', 'ES'), ('Atlantic/Cape_Verde', 'CV'), ('Atlantic/Faeroe', 'FO'), ('Atlantic/Faroe', 'FO'),
                  ('Atlantic/Jan_Mayen', 'NO'), ('Atlantic/Madeira', 'PT'), ('Atlantic/Reykjavik', 'IS'), ('Atlantic/South_Georgia', 'GS'), ('Atlantic/St_Helena', 'SH'),
                  ('Atlantic/Stanley', 'FK'), ('Australia/ACT', 'AU'), ('Australia/Adelaide', 'AU'), ('Australia/Brisbane', 'AU'), ('Australia/Broken_Hill', 'AU'),
                  ('Australia/Canberra', 'AU'), ('Australia/Currie', 'AU'), ('Australia/Darwin', 'AU'), ('Australia/Eucla', 'AU'), ('Australia/Hobart', 'AU'),
                  ('Australia/Lindeman', 'AU'), ('Australia/Lord_Howe', 'AU'), ('Australia/Melbourne', 'AU'), ('Australia/NSW', 'AU'), ('Australia/North', 'AU'),
                  ('Australia/Perth', 'AU'), ('Australia/Queensland', 'AU'), ('Australia/South', 'AU'), ('Australia/Sydney', 'AU'), ('Australia/Tasmania', 'AU'),
                  ('Australia/Victoria', 'AU'), ('Australia/West', 'AU'), ('Australia/Yancowinna', 'AU'), ('Brazil/Acre', 'BR'), ('Brazil/DeNoronha', 'BR'),
                  ('Brazil/East', 'BR'), ('Brazil/West', 'BR'), ('Canada/Atlantic', 'CA'), ('Canada/Central', 'CA'), ('Canada/Eastern', 'CA'),
                  ('Canada/Mountain', 'CA'), ('Canada/Newfoundland', 'CA'), ('Canada/Pacific', 'CA'), ('Canada/Saskatchewan', 'CA'), ('Canada/Yukon', 'CA'),
                  ('Chile/Continental', 'CL'), ('Cuba', 'CU'), ('Egypt', 'EG'), ('Eire', 'IE'), ('Europe/Amsterdam', 'NL'),
                  ('Europe/Andorra', 'AD'), ('Europe/Astrakhan', 'RU'), ('Europe/Athens', 'GR'), ('Europe/Belfast', 'GB'), ('Europe/Belgrade', 'RS'),
                  ('Europe/Berlin', 'DE'), ('Europe/Bratislava', 'SK'), ('Europe/Brussels', 'BE'), ('Europe/Bucharest', 'RO'), ('Europe/Budapest', 'HU'),
                  ('Europe/Busingen', 'DE'), ('Europe/Chisinau', 'MD'), ('Europe/Copenhagen', 'DK'), ('Europe/Dublin', 'IE'), ('Europe/Gibraltar', 'GI'),
                  ('Europe/Guernsey', 'GG'), ('Europe/Helsinki', 'FI'), ('Europe/Isle_of_Man', 'IM'), ('Europe/Istanbul', 'TR'), ('Europe/Jersey', 'JE'),
                  ('Europe/Kaliningrad', 'RU'), ('Europe/Kiev', 'UA'), ('Europe/Kirov', 'RU'), ('Europe/Kyiv', 'UA'), ('Europe/Lisbon', 'PT'),
                  ('Europe/Ljubljana', 'SI'), ('Europe/London', 'GB'), ('Europe/Luxembourg', 'LU'), ('Europe/Madrid', 'ES'), ('Europe/Malta', 'MT'),
                  ('Europe/Mariehamn', 'AX'), ('Europe/Minsk', 'BY'), ('Europe/Monaco', 'MC'), ('Europe/Moscow', 'RU'), ('Europe/Nicosia', 'CY'),
                  ('Europe/Oslo', 'NO'), ('Europe/Paris', 'FR'), ('Europe/Podgorica', 'ME'), ('Europe/Prague', 'CZ'), ('Europe/Riga', 'LV'),
                  ('Europe/Rome', 'IT'), ('Europe/Samara', 'RU'), ('Europe/San_Marino', 'SM'), ('Europe/Sarajevo', 'BA'), ('Europe/Saratov', 'RU'),
                  ('Europe/Simferopol', 'UA'), ('Europe/Skopje', 'MK'), ('Europe/Sofia', 'BG'), ('Europe/Stockholm', 'SE'), ('Europe/Tallinn', 'EE'),
                  ('Europe/Tirane', 'AL'), ('Europe/Ulyanovsk', 'RU'), ('Europe/Uzhgorod', 'UA'), ('Europe/Vaduz', 'LI'), ('Europe/Vatican', 'VA'),
                  ('Europe/Vienna', 'AT'), ('Europe/Vilnius', 'LT'), ('Europe/Volgograd', 'RU'), ('Europe/Warsaw', 'PL'), ('Europe/Zagreb', 'HR'),
                  ('Europe/Zaporozhye', 'UA'), ('Europe/Zurich', 'CH'), ('GB', 'GB'), ('Hongkong', 'HK'), ('Iceland', 'IS'),
                  ('Indian/Antananarivo', 'MG'), ('Indian/Chagos', 'IO'), ('Indian/Christmas', 'CX'), ('Indian/Cocos', 'CC'), ('Indian/Comoro', 'KM'),
                  ('Indian/Kerguelen', 'TF'), ('Indian/Mahe', 'SC'), ('Indian/Maldives', 'MV'), ('Indian/Mauritius', 'MU'), ('Indian/Mayotte', 'YT'),
                  ('Indian/Reunion', 'RE'), ('Iran', 'IR'), ('Israel', 'IL'), ('Jamaica', 'JM'), ('Japan', 'JP'),
                  ('Libya', 'LY'), ('Mexico/BajaNorte', 'MX'), ('Mexico/BajaSur', 'MX'), ('Mexico/General', 'MX'), ('NZ', 'NZ'),
                  ('Navajo', 'US'), ('PRC', 'CN'), ('Pacific/Apia', 'WS'), ('Pacific/Auckland', 'NZ'), ('Pacific/Bougainville', 'PG'),
                  ('Pacific/Chatham', 'NZ'), ('Pacific/Chuuk', 'FM'), ('Pacific/Easter', 'CL'), ('Pacific/Efate', 'VU'), ('Pacific/Enderbury', 'KI'),
                  ('Pacific/Fakaofo', 'TK'), ('Pacific/Fiji', 'FJ'), ('Pacific/Funafuti', 'TV'), ('Pacific/Galapagos', 'EC'), ('Pacific/Gambier', 'PF'),
                  ('Pacific/Guadalcanal', 'SB'), ('Pacific/Guam', 'GU'), ('Pacific/Honolulu', 'US'), ('Pacific/Johnston', 'US'), ('Pacific/Kanton', 'KI'),
                  ('Pacific/Kiritimati', 'KI'), ('Pacific/Kosrae', 'FM'), ('Pacific/Kwajalein', 'MH'), ('Pacific/Majuro', 'MH'), ('Pacific/Marquesas', 'PF'),
                  ('Pacific/Midway', 'UM'), ('Pacific/Nauru', 'NR'), ('Pacific/Niue', 'NU'), ('Pacific/Norfolk', 'NF'), ('Pacific/Noumea', 'NC'),
                  ('Pacific/Pago_Pago', 'AS'), ('Pacific/Palau', 'PW'), ('Pacific/Pitcairn', 'PN'), ('Pacific/Pohnpei', 'FM'), ('Pacific/Ponape', 'FM'),
                  ('Pacific/Port_Moresby', 'PG'), ('Pacific/Rarotonga', 'CK'), ('Pacific/Saipan', 'MP'), ('Pacific/Tahiti', 'PF'), ('Pacific/Tarawa', 'KI'),
                  ('Pacific/Tongatapu', 'TO'), ('Pacific/Truk', 'FM'), ('Pacific/Wake', 'UM'), ('Pacific/Wallis', 'WF'), ('Pacific/Yap', 'FM'),
                  ('Poland', 'PL'), ('Portugal', 'PT'), ('ROC', 'TW'), ('ROK', 'KR'), ('Singapore', 'SG'),
                  ('Turkey', 'TR'), ('US/Alaska', 'US'), ('US/Aleutian', 'US'), ('US/Arizona', 'US'), ('US/Central', 'US'),
                  ('US/East-Indiana', 'US'), ('US/Eastern', 'US'), ('US/Hawaii', 'US'), ('US/Indiana-Starke', 'US'), ('US/Michigan', 'US'),
                  ('US/Mountain', 'US'), ('US/Pacific', 'US')
                ) AS x(tz, country);
                UPDATE analytics_zones z SET known = true WHERE EXISTS (SELECT 1 FROM pg_timezone_names n WHERE n.name = z.tz);
                """);

            // What sent a visit, as 'kind:Name', from the linking site's host or, for the browsers built into apps
            // (which send no link), the app named in the user agent. Empty when neither says.
            migrationBuilder.Sql("""
                CREATE FUNCTION analytics_referrer(host text, agent text) RETURNS text
                LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
                  SELECT CASE
                    WHEN h ~ '^(mail\.google|mail\.yahoo|outlook\.live|outlook\.office|outlook\.office365|mail\.proton|mail\.aol)\.' OR h ~ '(^|\.)(gmail|fastmail)\.com$' OR h = 'com.google.android.gm' THEN 'chat:Email'
                    WHEN h ~ '(^|\.)(chatgpt\.com|chat\.openai\.com)$' THEN 'assistant:ChatGPT'
                    WHEN h ~ '(^|\.)perplexity\.ai$' THEN 'assistant:Perplexity'
                    WHEN h ~ '(^|\.)claude\.ai$' THEN 'assistant:Claude'
                    WHEN h = 'gemini.google.com' THEN 'assistant:Gemini'
                    WHEN h = 'copilot.microsoft.com' THEN 'assistant:Copilot'
                    WHEN h ~ '^(www\.|m\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$' OR h = 'com.google.android.googlequicksearchbox' THEN 'search:Google'
                    WHEN h ~ '(^|\.)bing\.com$' THEN 'search:Bing'
                    WHEN h ~ '(^|\.)duckduckgo\.com$' THEN 'search:DuckDuckGo'
                    WHEN h ~ '(^|\.)yahoo\.(com|co\.jp)$' THEN 'search:Yahoo'
                    WHEN h ~ '(^|\.)(yandex\.[a-z.]+|ya\.ru)$' THEN 'search:Yandex'
                    WHEN h ~ '(^|\.)baidu\.com$' THEN 'search:Baidu'
                    WHEN h = 'search.brave.com' THEN 'search:Brave Search'
                    WHEN h ~ '(^|\.)ecosia\.org$' THEN 'search:Ecosia'
                    WHEN h ~ '(^|\.)startpage\.com$' THEN 'search:Startpage'
                    WHEN h ~ '(^|\.)kagi\.com$' THEN 'search:Kagi'
                    WHEN h ~ '(^|\.)qwant\.com$' THEN 'search:Qwant'
                    WHEN h ~ '(^|\.)naver\.com$' THEN 'search:Naver'
                    WHEN h ~ '(^|\.)(reddit\.com|redd\.it)$' OR h = 'com.reddit.frontpage' THEN 'social:Reddit'
                    WHEN h ~ '(^|\.)(twitter\.com|x\.com)$' OR h = 't.co' THEN 'social:X'
                    WHEN h ~ '(^|\.)(facebook\.com|fb\.com|fb\.me)$' THEN 'social:Facebook'
                    WHEN h ~ '(^|\.)instagram\.com$' THEN 'social:Instagram'
                    WHEN h ~ '(^|\.)tiktok\.com$' THEN 'social:TikTok'
                    WHEN h ~ '(^|\.)(youtube\.com|youtu\.be)$' THEN 'social:YouTube'
                    WHEN h ~ '(^|\.)(linkedin\.com|lnkd\.in)$' THEN 'social:LinkedIn'
                    WHEN h ~ '(^|\.)pinterest\.[a-z.]+$' THEN 'social:Pinterest'
                    WHEN h ~ '(^|\.)threads\.(net|com)$' THEN 'social:Threads'
                    WHEN h ~ '(^|\.)bsky\.app$' THEN 'social:Bluesky'
                    WHEN h ~ '(^|\.)(mastodon|mstdn)\.[a-z.]+$' THEN 'social:Mastodon'
                    WHEN h = 'news.ycombinator.com' THEN 'social:Hacker News'
                    WHEN h ~ '(^|\.)producthunt\.com$' THEN 'social:Product Hunt'
                    WHEN h ~ '(^|\.)twitch\.tv$' THEN 'social:Twitch'
                    WHEN h ~ '(^|\.)tumblr\.com$' THEN 'social:Tumblr'
                    WHEN h ~ '(^|\.)snapchat\.com$' THEN 'social:Snapchat'
                    WHEN h ~ '(^|\.)vk\.com$' THEN 'social:VK'
                    WHEN h = 'lobste.rs' THEN 'social:Lobsters'
                    WHEN h ~ '(^|\.)(whatsapp\.com|wa\.me)$' THEN 'chat:WhatsApp'
                    WHEN h ~ '(^|\.)(t\.me|telegram\.org)$' THEN 'chat:Telegram'
                    WHEN h ~ '(^|\.)(discord\.com|discordapp\.com)$' THEN 'chat:Discord'
                    WHEN h ~ '(^|\.)slack\.com$' THEN 'chat:Slack'
                    WHEN h ~ '^teams\.(microsoft|live)\.com$' THEN 'chat:Microsoft Teams'
                    WHEN h ~ '(^|\.)messenger\.com$' THEN 'chat:Messenger'
                    WHEN h ~ '(^|\.)itch\.io$' THEN 'portal:itch.io'
                    WHEN h ~ '(^|\.)poki\.com$' THEN 'portal:Poki'
                    WHEN h ~ '(^|\.)crazygames\.com$' THEN 'portal:CrazyGames'
                    WHEN h ~ '(^|\.)newgrounds\.com$' THEN 'portal:Newgrounds'
                    WHEN h ~ '(^|\.)kongregate\.com$' THEN 'portal:Kongregate'
                    WHEN h <> '' THEN 'site:' || left(regexp_replace(h, '^www\.', ''), 70)
                    WHEN a ~ 'Instagram' THEN 'social:Instagram'
                    WHEN a ~ 'FBAN|FBAV|FB_IAB' THEN 'social:Facebook'
                    WHEN a ~* 'musical_ly|TikTok|Bytedance' THEN 'social:TikTok'
                    WHEN a ~ 'Snapchat' THEN 'social:Snapchat'
                    WHEN a ~ 'Twitter' THEN 'social:X'
                    WHEN a ~ 'LinkedInApp' THEN 'social:LinkedIn'
                    WHEN a ~ 'Pinterest' THEN 'social:Pinterest'
                    WHEN a ~ 'Reddit/' THEN 'social:Reddit'
                    WHEN a ~ 'MicroMessenger' THEN 'chat:WeChat'
                    WHEN a ~ 'WhatsApp' THEN 'chat:WhatsApp'
                    WHEN a ~ ' Line/' THEN 'chat:LINE'
                    WHEN a ~ 'GSA/' THEN 'search:Google'
                    ELSE '' END
                  FROM (SELECT lower(coalesce(host, '')) AS h, coalesce(agent, '') AS a) x
                $$;
                """);

            // The kind of arrival. A link the game made itself (a room, a shared result) says more than whatever carried it.
            migrationBuilder.Sql("""
                CREATE FUNCTION analytics_channel(landing text, host text, utm_source text, utm_medium text, agent text, standalone boolean) RETURNS text
                LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
                  SELECT CASE
                    WHEN landing = 'room' THEN 'invite'
                    WHEN landing = 'challenge' THEN 'share'
                    WHEN landing = 'resume' THEN 'resume'
                    WHEN coalesce(utm_source, '') <> '' OR coalesce(utm_medium, '') <> '' THEN 'campaign'
                    WHEN landing = 'track-page' THEN 'page'
                    WHEN analytics_referrer(host, agent) <> '' THEN split_part(analytics_referrer(host, agent), ':', 1)
                    WHEN standalone THEN 'app'
                    ELSE 'direct' END
                $$;
                """);

            // The name of what sent it: the campaign's own name when the link was tagged, else the site or app.
            migrationBuilder.Sql("""
                CREATE FUNCTION analytics_source(host text, utm_source text, agent text) RETURNS text
                LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
                  SELECT left(CASE WHEN coalesce(utm_source, '') <> '' THEN utm_source
                                   ELSE nullif(substring(analytics_referrer(host, agent) from position(':' in analytics_referrer(host, agent)) + 1), '') END, 80)
                $$;
                """);

            // Had this browser played before this visit? Its own count of visits says so, and so does a save with races
            // in it (someone who played before the analytics existed).
            migrationBuilder.Sql("""
                CREATE FUNCTION analytics_back(context jsonb) RETURNS boolean
                LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
                  SELECT coalesce(analytics_num(context->'nth') > 1, false) OR coalesce(analytics_num(context#>'{progress,races}') > 0, false)
                $$;
                """);

            migrationBuilder.Sql("""
                UPDATE analytics_visits v SET
                  country = (SELECT z.country FROM analytics_zones z WHERE z.tz = v.context->>'tz'),
                  source = analytics_source(v.referrer_host, v.utm_source, v.user_agent),
                  channel = analytics_channel(v.landing, v.referrer_host, v.utm_source, v.utm_medium, v.user_agent, v.standalone),
                  back = analytics_back(v.context);
                """);

            // The per-race view, with more of what a race says: how close it was, who else was in it, how it ran.
            migrationBuilder.Sql("DROP VIEW analytics_races;");
            migrationBuilder.Sql("""
                CREATE VIEW analytics_races AS
                SELECT s.id, s.visit_id, s.visitor_id, s.seq, s.at,
                       left(s.props->>'track', 64) AS track,
                       left(coalesce(s.props->>'mode', 'race'), 16) AS mode,
                       CASE WHEN s.props->>'online' = 'true' THEN 'yes' ELSE 'no' END AS online,
                       left(s.props->>'cc', 8) AS cc,
                       left(s.props->>'level', 16) AS level,
                       left(s.props->>'players', 4) AS players,
                       CASE WHEN jsonb_typeof(s.props->'racers') = 'array' THEN left(s.props->'racers'->>0, 64) END AS racer,
                       CASE WHEN jsonb_typeof(s.props->'controls') = 'array' THEN left(s.props->'controls'->>0, 16) END AS controls,
                       analytics_num(s.props->'laps') AS laps,
                       CASE WHEN e.props->>'outcome' IN ('finished', 'quit', 'restart') THEN e.props->>'outcome' ELSE 'closed' END AS outcome,
                       analytics_num(e.props->'rank') AS place,
                       analytics_num(e.props->'time') AS seconds,
                       analytics_num(e.props->'progress') AS progress,
                       analytics_num(e.props->'rescues') AS rescues,
                       analytics_num(e.props->'walls') AS walls,
                       analytics_num(e.props->'fps') AS fps,
                       analytics_num(s.props->'race') AS race_no,
                       analytics_num(s.props->'career') AS career,
                       analytics_num(s.props->'humans') AS humans,
                       analytics_num(s.props->'field') AS field,
                       left(s.props->>'room', 8) AS room,
                       analytics_num(e.props->'gap') AS gap,
                       analytics_num(e.props->'slow_frames') AS slow,
                       analytics_num(e.props->'hits_taken') AS hits_taken,
                       analytics_num(e.props->'hits_given') AS hits_given,
                       analytics_num(e.props->'pauses') AS pauses,
                       left(coalesce(e.props->>'quality', s.props#>>'{settings,quality}'), 16) AS quality,
                       e.at AS ended_at,
                       e.props->'p' AS detail
                FROM analytics_events s
                LEFT JOIN LATERAL (
                  SELECT x.props, x.at FROM analytics_events x
                  WHERE x.visit_id = s.visit_id AND x.name = 'race_end' AND x.props->'race' = s.props->'race'
                  ORDER BY x.seq LIMIT 1) e ON true
                WHERE s.name = 'race_start';
                """);

            // One row per browser that has played: how it first arrived, and how much it has played since.
            migrationBuilder.Sql("""
                CREATE VIEW analytics_people AS
                SELECT f.visitor_id, f.first_visit, f.first_at, f.back AS known_before, f.channel, f.source, f.country, f.device, f.platform, f.landing,
                       a.visits, a.days, a.seconds, a.last_at, a.player_id
                FROM (SELECT DISTINCT ON (visitor_id) visitor_id, id AS first_visit, started_at AS first_at, back, channel, source, country, device, platform, landing
                      FROM analytics_visits WHERE NOT automated ORDER BY visitor_id, started_at) f
                JOIN (SELECT visitor_id, count(*) AS visits, count(DISTINCT (started_at AT TIME ZONE 'UTC')::date) AS days,
                             sum(active_seconds) AS seconds, max(last_seen_at) AS last_at,
                             (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id
                      FROM analytics_visits WHERE NOT automated GROUP BY 1) a USING (visitor_id);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP VIEW analytics_people;");
            migrationBuilder.Sql("DROP VIEW analytics_races;");
            migrationBuilder.Sql("""
                CREATE VIEW analytics_races AS
                SELECT s.id, s.visit_id, s.visitor_id, s.seq, s.at,
                       left(s.props->>'track', 64) AS track,
                       left(coalesce(s.props->>'mode', 'race'), 16) AS mode,
                       CASE WHEN s.props->>'online' = 'true' THEN 'yes' ELSE 'no' END AS online,
                       left(s.props->>'cc', 8) AS cc,
                       left(s.props->>'level', 16) AS level,
                       left(s.props->>'players', 4) AS players,
                       CASE WHEN jsonb_typeof(s.props->'racers') = 'array' THEN left(s.props->'racers'->>0, 64) END AS racer,
                       CASE WHEN jsonb_typeof(s.props->'controls') = 'array' THEN left(s.props->'controls'->>0, 16) END AS controls,
                       analytics_num(s.props->'laps') AS laps,
                       CASE WHEN e.props->>'outcome' IN ('finished', 'quit', 'restart') THEN e.props->>'outcome' ELSE 'closed' END AS outcome,
                       analytics_num(e.props->'rank') AS place,
                       analytics_num(e.props->'time') AS seconds,
                       analytics_num(e.props->'progress') AS progress,
                       analytics_num(e.props->'rescues') AS rescues,
                       analytics_num(e.props->'walls') AS walls,
                       analytics_num(e.props->'fps') AS fps
                FROM analytics_events s
                LEFT JOIN LATERAL (
                  SELECT x.props FROM analytics_events x
                  WHERE x.visit_id = s.visit_id AND x.name = 'race_end' AND x.props->'race' = s.props->'race'
                  ORDER BY x.seq LIMIT 1) e ON true
                WHERE s.name = 'race_start';
                """);
            migrationBuilder.Sql("DROP FUNCTION analytics_back(jsonb);");
            migrationBuilder.Sql("DROP FUNCTION analytics_source(text, text, text);");
            migrationBuilder.Sql("DROP FUNCTION analytics_channel(text, text, text, text, text, boolean);");
            migrationBuilder.Sql("DROP FUNCTION analytics_referrer(text, text);");
            migrationBuilder.Sql("DROP TABLE analytics_zones;");

            migrationBuilder.DropColumn(
                name: "back",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "channel",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "country",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "source",
                table: "analytics_visits");
        }
    }
}
