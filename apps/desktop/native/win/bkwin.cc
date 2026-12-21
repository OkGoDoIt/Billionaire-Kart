/* What Electron has no call for on Windows. Node's stable C interface (Node-API), so a new Electron needs no new build.
   Loaded by winhelp.js, which carries on without it. scripts/native-win.mjs builds it, on Windows only.

     getKeys()                  -> { sticky, toggle, filter }: the flags of Windows' three keyboard shortcuts, or null
     energySaver()              -> true while Windows is saving energy, false while off, or null when unavailable
     savedGames()               -> the current user's Saved Games known folder, including redirection
     withSaveLock(path, cb)     -> run a synchronous save transaction, closing the handle even on a JS exception
     setKeys({ sticky, … })     -> true when all of them were taken. For this sign-in only: nothing goes to the registry
     fullName(cb)               -> cb(name): the account's full name, or ''. Off the main thread: a work domain may be slow
     canShare()                 -> whether this Windows has the Share window
     share(hwnd, data, cb)      -> opens it. data: { title, text, url, file, thumb }, where
                                   file is a picture's path and thumb the bytes of a small one to show; cb(what, app): 'chosen' with the app's name,
                                   'done', 'cancelled', or 'failed'. It may say more than one, or nothing at all
   Every handler Windows calls returns normally whatever happens: an error out of DataRequested ends the program. */
#include <windows.h>
#include <powrprof.h>
#include <powersetting.h>
#include <atomic>
#include <lm.h>
#define SECURITY_WIN32
#include <security.h>
#include <shobjidl_core.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shcore.h>
#include <node_api.h>
#include <memory>
#include <string>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.ApplicationModel.DataTransfer.h>
#include <winrt/Windows.Storage.h>
#include <winrt/Windows.Storage.Streams.h>

namespace dt = winrt::Windows::ApplicationModel::DataTransfer;
namespace st = winrt::Windows::Storage;
namespace wf = winrt::Windows::Foundation;

namespace {

// ---- small conversions ------------------------------------------------------------------------------------------

std::wstring Text(napi_env env, napi_value v) {
  napi_valuetype type = napi_undefined;
  if (!v || napi_typeof(env, v, &type) != napi_ok || type != napi_string) return {};
  size_t n = 0;
  if (napi_get_value_string_utf16(env, v, nullptr, 0, &n) != napi_ok) return {};
  std::wstring s(n + 1, L'\0');
  napi_get_value_string_utf16(env, v, reinterpret_cast<char16_t*>(s.data()), n + 1, &n);
  s.resize(n);
  return s;
}
std::wstring Field(napi_env env, napi_value object, const char* name) {
  napi_value v = nullptr;
  return napi_get_named_property(env, object, name, &v) == napi_ok ? Text(env, v) : std::wstring();
}
napi_value Text(napi_env env, const std::wstring& s) {
  napi_value v = nullptr;
  napi_create_string_utf16(env, reinterpret_cast<const char16_t*>(s.data()), s.size(), &v);
  return v;
}
napi_value Bool(napi_env env, bool b) { napi_value v = nullptr; napi_get_boolean(env, b, &v); return v; }
napi_value Null(napi_env env) { napi_value v = nullptr; napi_get_null(env, &v); return v; }

napi_value SavedGames(napi_env env, napi_callback_info) {
  PWSTR dir = nullptr;
  const HRESULT hr = SHGetKnownFolderPath(FOLDERID_SavedGames, KF_FLAG_CREATE, nullptr, &dir);
  napi_value result = SUCCEEDED(hr) && dir ? Text(env, std::wstring(dir)) : Null(env);
  CoTaskMemFree(dir);
  return result;
}

// The two installations can see different AppData directories. Serialize through a
// handle in Saved Games. An abandoned file is harmless: Windows owns the lock and
// releases it on process death. No polling a PID or deleting another writer's lock.
napi_value WithSaveLock(napi_env env, napi_callback_info info) {
  size_t n = 2;
  napi_value args[2] = {}, self = nullptr, result = nullptr;
  if (napi_get_cb_info(env, info, &n, args, &self, nullptr) != napi_ok || n != 2) return Null(env);
  const auto path = Text(env, args[0]);
  HANDLE file = CreateFileW(path.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr,
                            OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (file == INVALID_HANDLE_VALUE) {
    const DWORD err = GetLastError();
    napi_throw_error(env, err == ERROR_SHARING_VIOLATION ? "EBUSY" : "EACCES", "Save lock unavailable");
    return nullptr;
  }
  const auto status = napi_call_function(env, self, args[1], 0, nullptr, &result);
  CloseHandle(file);
  return status == napi_ok ? result : nullptr;
}

// Windows 11's Energy Saver can be active even while plugged in. This is GUID_ENERGY_SAVER_STATUS
// from winnt.h, also when building with an SDK old enough not to have the name yet.
constexpr GUID SaverSetting = {0x550e8400, 0xe29b, 0x41d4, {0xa7, 0x16, 0x44, 0x66, 0x55, 0x44, 0x00, 0x00}};
std::atomic<int> saver{-1};
HPOWERNOTIFY watching = nullptr;
ULONG CALLBACK SaverChanged(PVOID, ULONG type, PVOID data) {
  if (type != PBT_POWERSETTINGCHANGE || !data) return ERROR_SUCCESS;
  auto info = static_cast<POWERBROADCAST_SETTING*>(data);
  if (info->PowerSetting == SaverSetting && info->DataLength == sizeof(DWORD)) {
    DWORD mode = 0;
    memcpy(&mode, info->Data, sizeof(mode));
    if (mode <= 2) saver = static_cast<int>(mode);   // Off, Standard, or High Savings
  }
  return ERROR_SUCCESS;
}
void StopPower(void*) {
  if (watching) PowerSettingUnregisterNotification(watching);
  watching = nullptr;
}
napi_value EnergySaver(napi_env env, napi_callback_info) {
  const int mode = saver.load();
  if (mode >= 0) return Bool(env, mode != 0);
  // Windows 10 Battery Saver and until the first notification arrives.
  SYSTEM_POWER_STATUS status{};
  if (!GetSystemPowerStatus(&status) || status.SystemStatusFlag > 1) return Null(env);
  return Bool(env, status.SystemStatusFlag == 1);
}

// ---- the keyboard shortcuts of Sticky Keys, Toggle Keys, and Filter Keys -----------------------------------------

template <class T> bool Read(UINT what, T& k) { k = {}; k.cbSize = sizeof(T); return SystemParametersInfoW(what, sizeof(T), &k, 0) != 0; }

napi_value GetKeys(napi_env env, napi_callback_info) {
  STICKYKEYS s; TOGGLEKEYS t; FILTERKEYS f;
  if (!Read(SPI_GETSTICKYKEYS, s) || !Read(SPI_GETTOGGLEKEYS, t) || !Read(SPI_GETFILTERKEYS, f)) return Null(env);
  napi_value o = nullptr, v = nullptr;
  napi_create_object(env, &o);
  napi_create_uint32(env, s.dwFlags, &v); napi_set_named_property(env, o, "sticky", v);
  napi_create_uint32(env, t.dwFlags, &v); napi_set_named_property(env, o, "toggle", v);
  napi_create_uint32(env, f.dwFlags, &v); napi_set_named_property(env, o, "filter", v);
  return o;
}

template <class T> bool Write(napi_env env, napi_value object, const char* name, UINT get, UINT set) {
  napi_value v = nullptr; napi_valuetype type = napi_undefined; uint32_t flags = 0;
  if (napi_get_named_property(env, object, name, &v) != napi_ok || napi_typeof(env, v, &type) != napi_ok || type != napi_number) return true;   // not asked for
  if (napi_get_value_uint32(env, v, &flags) != napi_ok) return false;
  T k;
  if (!Read(get, k)) return false;
  if (k.dwFlags == flags) return true;
  k.dwFlags = flags;
  return SystemParametersInfoW(set, sizeof(T), &k, 0) != 0;
}

napi_value SetKeys(napi_env env, napi_callback_info info) {
  size_t n = 1; napi_value a[1] = {}; napi_valuetype type = napi_undefined;
  napi_get_cb_info(env, info, &n, a, nullptr, nullptr);
  if (n < 1 || napi_typeof(env, a[0], &type) != napi_ok || type != napi_object) return Bool(env, false);
  bool s = Write<STICKYKEYS>(env, a[0], "sticky", SPI_GETSTICKYKEYS, SPI_SETSTICKYKEYS);
  bool t = Write<TOGGLEKEYS>(env, a[0], "toggle", SPI_GETTOGGLEKEYS, SPI_SETTOGGLEKEYS);
  bool f = Write<FILTERKEYS>(env, a[0], "filter", SPI_GETFILTERKEYS, SPI_SETFILTERKEYS);
  return Bool(env, s && t && f);
}

// ---- the account's full name -------------------------------------------------------------------------------------

struct NameWork { napi_async_work work = nullptr; napi_ref cb = nullptr; std::wstring name; };

void FindName(napi_env, void* data) {
  auto* w = static_cast<NameWork*>(data);
  wchar_t user[UNLEN + 1] = {}; DWORD n = UNLEN + 1;
  if (GetUserNameW(user, &n)) {
    USER_INFO_10* info = nullptr;
    if (NetUserGetInfo(nullptr, user, 10, reinterpret_cast<LPBYTE*>(&info)) == NERR_Success && info && info->usri10_full_name) w->name = info->usri10_full_name;
    if (info) NetApiBufferFree(info);
  }
  if (w->name.empty()) {
    wchar_t full[512] = {}; ULONG size = 512;
    if (GetUserNameExW(NameDisplay, full, &size)) w->name = full;
  }
}
void GiveName(napi_env env, napi_status, void* data) {
  std::unique_ptr<NameWork> w(static_cast<NameWork*>(data));
  napi_value cb = nullptr, self = nullptr, arg = Text(env, w->name);
  napi_get_reference_value(env, w->cb, &cb);
  napi_get_undefined(env, &self);
  napi_call_function(env, self, cb, 1, &arg, nullptr);
  napi_delete_reference(env, w->cb);
  napi_delete_async_work(env, w->work);
}
napi_value FullName(napi_env env, napi_callback_info info) {
  size_t n = 1; napi_value a[1] = {}, label = nullptr; napi_valuetype type = napi_undefined;
  napi_get_cb_info(env, info, &n, a, nullptr, nullptr);
  if (n < 1 || napi_typeof(env, a[0], &type) != napi_ok || type != napi_function) return nullptr;
  auto* w = new NameWork;
  napi_create_reference(env, a[0], 1, &w->cb);
  napi_create_string_utf8(env, "bkwin:name", NAPI_AUTO_LENGTH, &label);
  napi_create_async_work(env, nullptr, label, FindName, GiveName, w, &w->work);
  napi_queue_async_work(env, w->work);
  return nullptr;
}

// ---- the Share window --------------------------------------------------------------------------------------------

/* One share: what is handed over, and the way back to JavaScript. Windows keeps parts of it for as long as it likes. */
struct Sharing {
  std::wstring title, text, url, file;
  std::string thumb;
  napi_threadsafe_function tell = nullptr;
  struct Said { std::string what; std::wstring app; };
  void Say(const char* what, const std::wstring& app = {}) {
    auto* s = new Said{what, app};
    if (napi_call_threadsafe_function(tell, s, napi_tsfn_nonblocking) != napi_ok) delete s;
  }
  ~Sharing() { if (tell) napi_release_threadsafe_function(tell, napi_tsfn_release); }
};

struct Kept { dt::DataTransferManager manager{nullptr}; };
auto& manager = (new Kept)->manager;                 // of the game's one window; never freed, as COM is gone before a static would be
HWND managerOf = nullptr;
winrt::event_token onRequested{}, onChosen{};

void Deliver(napi_env env, napi_value cb, void*, void* data) {
  std::unique_ptr<Sharing::Said> s(static_cast<Sharing::Said*>(data));
  if (!env || !cb) return;
  napi_value self = nullptr, args[2] = {};
  napi_get_undefined(env, &self);
  napi_create_string_utf8(env, s->what.c_str(), NAPI_AUTO_LENGTH, &args[0]);
  args[1] = Text(env, s->app);
  napi_call_function(env, self, cb, 2, args, nullptr);
}

void Fill(dt::DataRequestedEventArgs const& args, std::shared_ptr<Sharing> const& s) {
  auto request = args.Request();
  auto data = request.Data();
  data.Properties().Title(s->title.empty() ? L"Billionaire Kart" : s->title);
  if (!s->text.empty()) { data.Properties().Description(s->text); data.SetText(s->text); }
  if (!s->url.empty()) data.SetWebLink(wf::Uri(s->url));
  if (!s->thumb.empty()) {
    try {   // a picture that cannot be read is left out
      winrt::com_ptr<IStream> bytes;
      bytes.attach(SHCreateMemStream(reinterpret_cast<const BYTE*>(s->thumb.data()), static_cast<UINT>(s->thumb.size())));
      st::Streams::IRandomAccessStream stream{nullptr};
      winrt::check_hresult(CreateRandomAccessStreamOverStream(bytes.get(), BSOS_DEFAULT, winrt::guid_of<st::Streams::IRandomAccessStream>(), winrt::put_abi(stream)));
      data.Properties().Thumbnail(st::Streams::RandomAccessStreamReference::CreateFromStream(stream));
    } catch (...) { }
  }
  data.ShareCompleted([s](auto&&, auto&&) { s->Say("done"); });
  data.ShareCanceled([s](auto&&, auto&&) { s->Say("cancelled"); });
  if (s->file.empty()) return;
  auto deferral = request.GetDeferral();   // until the picture's file is open
  st::StorageFile::GetFileFromPathAsync(s->file).Completed([data, deferral](auto&& operation, wf::AsyncStatus status) {
    try {
      if (status == wf::AsyncStatus::Completed) {
        st::StorageFile file = operation.GetResults();
        data.SetBitmap(st::Streams::RandomAccessStreamReference::CreateFromFile(file));
        auto items = winrt::single_threaded_vector<st::IStorageItem>();
        items.Append(file);
        data.SetStorageItems(items);
      }
    } catch (...) { /* then it is shared without the picture */ }
    try { deferral.Complete(); } catch (...) { }
  });
}

napi_value CanShare(napi_env env, napi_callback_info) {
  try { return Bool(env, dt::DataTransferManager::IsSupported()); } catch (...) { return Bool(env, false); }
}

napi_value Share(napi_env env, napi_callback_info info) {
  size_t n = 3; napi_value a[3] = {}, label = nullptr; void* bytes = nullptr; size_t size = 0; napi_valuetype type = napi_undefined;
  napi_get_cb_info(env, info, &n, a, nullptr, nullptr);
  if (n < 3 || napi_get_buffer_info(env, a[0], &bytes, &size) != napi_ok || size < sizeof(HWND)) return Bool(env, false);
  if (napi_typeof(env, a[1], &type) != napi_ok || type != napi_object || napi_typeof(env, a[2], &type) != napi_ok || type != napi_function) return Bool(env, false);
  HWND hwnd = *static_cast<HWND*>(bytes);
  auto s = std::make_shared<Sharing>();
  s->title = Field(env, a[1], "title"); s->text = Field(env, a[1], "text"); s->url = Field(env, a[1], "url"); s->file = Field(env, a[1], "file");
  napi_value thumb = nullptr; bool isBuffer = false; void* at = nullptr; size_t length = 0;
  if (napi_get_named_property(env, a[1], "thumb", &thumb) == napi_ok && napi_is_buffer(env, thumb, &isBuffer) == napi_ok && isBuffer && napi_get_buffer_info(env, thumb, &at, &length) == napi_ok && length)
    s->thumb.assign(static_cast<const char*>(at), length);
  napi_create_string_utf8(env, "bkwin:share", NAPI_AUTO_LENGTH, &label);
  if (napi_create_threadsafe_function(env, a[2], nullptr, label, 0, 1, nullptr, nullptr, nullptr, Deliver, &s->tell) != napi_ok) return Bool(env, false);
  napi_unref_threadsafe_function(env, s->tell);
  try {
    auto interop = winrt::get_activation_factory<dt::DataTransferManager, IDataTransferManagerInterop>();
    if (!manager || managerOf != hwnd) {
      manager = nullptr;
      winrt::check_hresult(interop->GetForWindow(hwnd, winrt::guid_of<dt::DataTransferManager>(), winrt::put_abi(manager)));
      managerOf = hwnd;
    } else {
      manager.DataRequested(onRequested);      // the last share's handlers go
      manager.TargetApplicationChosen(onChosen);
    }
    onRequested = manager.DataRequested([s](auto&&, dt::DataRequestedEventArgs const& args) {
      try { Fill(args, s); } catch (...) { s->Say("failed"); }
    });
    onChosen = manager.TargetApplicationChosen([s](auto&&, dt::TargetApplicationChosenEventArgs const& args) {
      try { s->Say("chosen", std::wstring(args.ApplicationName())); } catch (...) { s->Say("chosen"); }
    });
    winrt::check_hresult(interop->ShowShareUIForWindow(hwnd));
    return Bool(env, true);
  } catch (...) { return Bool(env, false); }
}

napi_value Init(napi_env env, napi_value exports) {
  static DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS callback{SaverChanged, nullptr};
  if (PowerSettingRegisterNotification(&SaverSetting, DEVICE_NOTIFY_CALLBACK, &callback, &watching) == ERROR_SUCCESS)
    napi_add_env_cleanup_hook(env, StopPower, nullptr);
  const struct { const char* name; napi_callback fn; } all[] = {
    {"savedGames", SavedGames}, {"withSaveLock", WithSaveLock},
    {"energySaver", EnergySaver},
    {"getKeys", GetKeys}, {"setKeys", SetKeys}, {"fullName", FullName}, {"canShare", CanShare}, {"share", Share},
  };
  for (auto& f : all) {
    napi_value fn = nullptr;
    napi_create_function(env, f.name, NAPI_AUTO_LENGTH, f.fn, nullptr, &fn);
    napi_set_named_property(env, exports, f.name, fn);
  }
  return exports;
}

}  // namespace

NAPI_MODULE(bkwin, Init)
