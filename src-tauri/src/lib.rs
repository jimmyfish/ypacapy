mod auth;
mod clipboard;
mod conns;
mod console;
mod db;
mod drivers;
mod fonts;
mod guard;
mod keychain;
mod migrate;
mod paths;
mod settings;
mod ssh;
mod store;
mod text_pos;

use tauri::Manager;

#[cfg(target_os = "macos")]
mod menu {
    use tauri::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
    use tauri::{AppHandle, Emitter, Manager, Runtime};

    pub const CLOSE_TAB: &str = "close_tab";
    pub const CLOSE_CONN: &str = "close_conn";
    pub const CLOSE_WINDOW: &str = "close_window";
    pub const SETTINGS: &str = "settings";
    pub const ABOUT: &str = "about";
    pub const CHECK_UPDATES: &str = "check_updates";
    pub const IMPORT_CONNS: &str = "import_conns";
    pub const EXPORT_CONNS: &str = "export_conns";

    /// ⌘W closes the tab, ⇧⌘W the connection in front (both handled by the frontend); "Close Window" has no key.
    pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
        let pkg = app.package_info();

        let app_menu = Submenu::with_items(
            app,
            pkg.name.clone(),
            true,
            &[
                // Our own About dialog (the native panel takes plain text only), and the update check
                &MenuItem::with_id(app, ABOUT, format!("About {}", pkg.name), true, None::<&str>)?,
                &MenuItem::with_id(app, CHECK_UPDATES, "Check for Updates…", true, None::<&str>)?,
                &PredefinedMenuItem::separator(app)?,
                &MenuItem::with_id(app, SETTINGS, "Settings…", true, Some("CmdOrCtrl+,"))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;

        let file = Submenu::with_items(
            app,
            "File",
            true,
            &[
                &MenuItem::with_id(app, IMPORT_CONNS, "Import Connections…", true, None::<&str>)?,
                &MenuItem::with_id(app, EXPORT_CONNS, "Export Connections…", true, None::<&str>)?,
                &PredefinedMenuItem::separator(app)?,
                &MenuItem::with_id(app, CLOSE_TAB, "Close Tab", true, Some("CmdOrCtrl+W"))?,
                &MenuItem::with_id(app, CLOSE_CONN, "Close Connection", true, Some("CmdOrCtrl+Shift+W"))?,
                &MenuItem::with_id(app, CLOSE_WINDOW, "Close Window", true, None::<&str>)?,
            ],
        )?;

        // Edit items are what make ⌘C/⌘V/⌘Z/⌘A work inside the webview on macOS.
        let edit = Submenu::with_items(
            app,
            "Edit",
            true,
            &[
                &PredefinedMenuItem::undo(app, None)?,
                &PredefinedMenuItem::redo(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::cut(app, None)?,
                &PredefinedMenuItem::copy(app, None)?,
                &PredefinedMenuItem::paste(app, None)?,
                &PredefinedMenuItem::select_all(app, None)?,
            ],
        )?;

        let view = Submenu::with_items(app, "View", true, &[&PredefinedMenuItem::fullscreen(app, None)?])?;
        let window = Submenu::with_items(app, "Window", true, &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?])?;

        Menu::with_items(app, &[&app_menu, &file, &edit, &view, &window])
    }

    pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
        match event.id().as_ref() {
            CLOSE_TAB => {
                let _ = app.emit("menu:close-tab", ());
            }
            CLOSE_CONN => {
                let _ = app.emit("menu:close-conn", ());
            }
            SETTINGS => {
                let _ = app.emit("menu:settings", ());
            }
            ABOUT => {
                let _ = app.emit("menu:about", ());
            }
            CHECK_UPDATES => {
                let _ = app.emit("menu:check-updates", ());
            }
            IMPORT_CONNS => {
                let _ = app.emit("menu:import-conns", ());
            }
            EXPORT_CONNS => {
                let _ = app.emit("menu:export-conns", ());
            }
            CLOSE_WINDOW => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.close();
                }
            }
            _ => {}
        }
    }
}

/// rustls's process-wide crypto provider (ring), once for the whole app: reqwest is built with rustls-no-provider (it
/// panics building a client without one) and the Oracle driver's TCPS takes it too. Harmless to call again:
/// `rest::client` and Oracle's TLS setup call it too, for callers that never went through `run()` (the live tests).
pub(crate) fn tls_provider() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
}

pub fn run() {
    tls_provider();
    // before the builder: config windows open their webview (and its data store) ahead of setup()
    migrate::run();
    let builder = tauri::Builder::default();

    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::on_event);

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(settings::SettingsState::default())
        .manage(conns::ConnLock::default())
        .manage(guard::GuardState::default())
        .manage(db::DbState::default())
        .manage(store::LocalStore::default())
        .setup(|app| {
            // ~/.config/ypacapy on first run, and the settings Rust enforces, before any command
            paths::config_dir()?;
            if let Ok(v) = settings::read_file() {
                app.state::<settings::SettingsState>().set(&v);
            }
            // connections.toml from before security levels: written back with levels once, under the lock
            if let Err(e) = conns::migrate_legacy(&app.state::<conns::ConnLock>()) {
                eprintln!("ypacapy: could not update connections.toml: {e}");
            }
            // history of connections removed before removal took their history along (or while the app was
            // closed); skipped when connections.toml cannot be read or lists nothing, so a bad or missing
            // file never wipes history
            if let Some(conns) = conns::load().ok().filter(|c| !c.is_empty()) {
                let ids: Vec<String> = conns.into_iter().map(|c| c.id).collect();
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = handle.state::<store::LocalStore>().prune_history(&ids).await {
                        eprintln!("ypacapy: could not prune history: {e}");
                    }
                });
            }
            // console history: what each command sends, told to the window as console-entry
            console::init(app.handle().clone());
            db::start_heartbeat(app.handle().clone());
            // where downloaded drivers (DuckDB's helper) live; without a home folder they just read as not installed
            if let Some(base) = drivers::default_base() {
                drivers::init(base);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            settings::load_settings,
            settings::save_settings,
            clipboard::read_clipboard,
            conns::commands::list_connections,
            conns::commands::save_connection,
            conns::commands::delete_connection,
            conns::commands::duplicate_connection,
            conns::commands::touch_connection,
            conns::commands::set_level,
            conns::commands::set_group,
            conns::commands::set_pinned,
            conns::transfer::connection_secrets,
            conns::transfer::export_connections,
            conns::transfer::read_connections_file,
            conns::transfer::unlock_connections_file,
            conns::transfer::import_connections,
            db::test_connection,
            ssh::commands::ssh_config_hosts,
            ssh::commands::ssh_host_key,
            ssh::commands::ssh_trust_host_key,
            ssh::commands::ssh_remove_host_key,
            ssh::commands::ssh_known_host,
            db::open_connection,
            db::close_connection,
            db::load_schema,
            db::table_info,
            db::table_columns,
            db::object_sizes,
            db::object_ddl,
            db::schema_snapshot,
            db::explain_query,
            db::erd::schema_diagram,
            db::erd::schema_links,
            db::run_query,
            db::cancel_query,
            db::edits::apply_edits,
            db::edits::guard_ask,
            guard::commands::statement_at,
            guard::commands::statement_spans,
            db::mongo::mongo_find,
            db::mongo::mongo_stats,
            db::mongo::mongo_count,
            db::redis::redis_scan,
            db::redis::redis_delete_prefix,
            db::redis::redis_key,
            db::redis::redis_key_info,
            db::elastic::es_tree,
            db::elastic::es_search,
            db::elastic::es_search_request,
            db::elastic::es_count,
            db::elastic::es_index_info,
            db::qdrant::qd_tree,
            db::qdrant::qd_collection,
            db::qdrant::qd_points,
            db::qdrant::qd_points_request,
            db::qdrant::qd_count,
            db::qdrant::qd_point,
            db::qdrant::qd_info,
            auth::passphrase_status,
            auth::set_passphrase,
            auth::disable_passphrase,
            auth::reset_passphrase,
            auth::unlock_protect,
            auth::lock_protect,
            store::list_history,
            store::clear_history,
            store::list_saved,
            store::save_query,
            store::save_query_vars,
            store::delete_saved,
            store::load_workspace,
            store::save_workspace,
            fonts::list_fonts,
            paths::config_path,
            paths::write_text_file,
            paths::read_text_file,
            paths::write_binary_file,
            drivers::driver_status,
            drivers::driver_install,
            drivers::driver_cancel,
            drivers::driver_remove,
        ])
        .build(tauri::generate_context!())
        .expect("error while running ypacapy")
        .run(|_app, _event| {
            // Tauri sets the dev Dock icon from icons/icon.icns just before this Ready event
            // reaches us, so setting ours here replaces it.
            #[cfg(all(dev, target_os = "macos"))]
            if let tauri::RunEvent::Ready = _event {
                set_dev_dock_icon();
            }
        });
}

/// Puts the yellow DEV badge icon in the Dock and ⌘Tab while running under `tauri dev`.
/// Release builds keep the bundled icon.
#[cfg(all(dev, target_os = "macos"))]
fn set_dev_dock_icon() {
    use objc2::AllocAnyThread;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    const DEV_ICON: &[u8] = include_bytes!("../icons/dev/icon.png");

    // RunEvent::Ready is delivered on the main thread.
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let data = NSData::with_bytes(DEV_ICON);
    let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) else {
        return;
    };
    let app = NSApplication::sharedApplication(mtm);
    unsafe { app.setApplicationIconImage(Some(&image)) };
}
