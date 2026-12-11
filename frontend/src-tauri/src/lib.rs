use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::{Manager, RunEvent};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

struct BackendState {
  url: String,
  port: u16,
  child: Mutex<Option<Child>>,
}

#[tauri::command]
fn get_backend_url(state: tauri::State<'_, BackendState>) -> String {
  state.url.clone()
}

#[tauri::command]
fn get_app_data_dir(app: tauri::AppHandle) -> Result<String, String> {
  let data_dir = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Failed to resolve AppData directory: {}", e))?;
  let _ = std::fs::create_dir_all(&data_dir);
  Ok(data_dir.to_string_lossy().to_string())
}

#[tauri::command]
fn open_app_data_dir(app: tauri::AppHandle) -> Result<(), String> {
  let data_dir = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Failed to resolve AppData directory: {}", e))?;
  std::fs::create_dir_all(&data_dir)
    .map_err(|e| format!("Failed to create AppData directory: {}", e))?;

  #[cfg(target_os = "windows")]
  {
    let win_path = data_dir.to_string_lossy().replace('/', "\\");
    Command::new("explorer")
      .arg(win_path)
      .spawn()
      .map_err(|e| format!("Failed to open AppData directory: {}", e))?;
  }

  #[cfg(target_os = "macos")]
  {
    Command::new("open")
      .arg(&data_dir)
      .spawn()
      .map_err(|e| format!("Failed to open AppData directory: {}", e))?;
  }

  #[cfg(all(unix, not(target_os = "macos")))]
  {
    Command::new("xdg-open")
      .arg(&data_dir)
      .spawn()
      .map_err(|e| format!("Failed to open AppData directory: {}", e))?;
  }

  Ok(())
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
  if path.trim().is_empty() {
    return Err("Path cannot be empty".to_string());
  }

  #[cfg(target_os = "windows")]
  {
    let win_path = path.replace('/', "\\");
    Command::new("explorer")
      .arg(format!("/select,{}", win_path))
      .spawn()
      .map_err(|e| format!("Failed to reveal in Explorer: {}", e))?;
  }

  #[cfg(target_os = "macos")]
  {
    Command::new("open")
      .args(["-R", &path])
      .spawn()
      .map_err(|e| format!("Failed to reveal in Finder: {}", e))?;
  }

  #[cfg(all(unix, not(target_os = "macos")))]
  {
    let p = std::path::Path::new(&path);
    let target = if p.is_dir() {
      p.to_path_buf()
    } else {
      p.parent().map(|parent| parent.to_path_buf()).unwrap_or_else(|| p.to_path_buf())
    };
    Command::new("xdg-open")
      .arg(target)
      .spawn()
      .map_err(|e| format!("Failed to reveal in file manager: {}", e))?;
  }

  Ok(())
}

fn find_available_port(start: u16, end: u16) -> u16 {
  for port in start..=end {
    if TcpListener::bind(("127.0.0.1", port)).is_ok() {
      return port;
    }
  }
  TcpListener::bind(("127.0.0.1", 0))
    .and_then(|l| l.local_addr())
    .map(|addr| addr.port())
    .unwrap_or(start)
}

fn resolve_backend_executable(app: &tauri::AppHandle) -> Option<PathBuf> {
  let exe_name = if cfg!(target_os = "windows") {
    "writing-studio-backend.exe"
  } else {
    "writing-studio-backend"
  };

  let mut candidates: Vec<PathBuf> = Vec::new();
  if let Ok(resource_dir) = app.path().resource_dir() {
    candidates.push(resource_dir.join("backend").join(exe_name));
    candidates.push(resource_dir.join("resources").join("backend").join(exe_name));
    candidates.push(resource_dir.join(exe_name));
  }
  if let Ok(current_exe) = std::env::current_exe() {
    if let Some(parent) = current_exe.parent() {
      candidates.push(parent.join("backend").join(exe_name));
      candidates.push(parent.join(exe_name));
    }
  }

  candidates.into_iter().find(|p| p.is_file())
}

fn spawn_backend_in_background(app_handle: tauri::AppHandle, port: u16) {
  std::thread::spawn(move || {
    let Some(backend_exe) = resolve_backend_executable(&app_handle) else {
      return;
    };

    let data_dir = app_handle
      .path()
      .app_data_dir()
      .unwrap_or_else(|_| std::env::temp_dir().join("writing-studio"));
    let _ = std::fs::create_dir_all(&data_dir);

    let mut cmd = Command::new(&backend_exe);
    if let Some(parent) = backend_exe.parent() {
      cmd.current_dir(parent);
    }
    cmd.env("WRITING_STUDIO_HOST", "127.0.0.1");
    cmd.env("WRITING_STUDIO_PORT", port.to_string());
    cmd.env(
      "WRITING_STUDIO_DATA_DIR",
      data_dir.to_string_lossy().to_string(),
    );
    cmd.env("ENVIRONMENT", "production");

    #[cfg(target_os = "windows")]
    {
      const CREATE_NO_WINDOW: u32 = 0x08000000;
      cmd.creation_flags(CREATE_NO_WINDOW);
    }

    if let Ok(child) = cmd.spawn() {
      let state = app_handle.state::<BackendState>();
      if let Ok(mut guard) = state.child.lock() {
        *guard = Some(child);
      }
    }
  });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let should_auto_spawn =
    !cfg!(debug_assertions) || std::env::var("WRITING_STUDIO_AUTO_SPAWN_BACKEND").as_deref() == Ok("1");
  let port = if should_auto_spawn {
    find_available_port(8000, 8025)
  } else {
    std::env::var("WRITING_STUDIO_PORT")
      .ok()
      .and_then(|v| v.trim().parse::<u16>().ok())
      .unwrap_or(8000)
  };
  let backend_url = format!("http://127.0.0.1:{}", port);

  let app = tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .manage(BackendState {
      url: backend_url,
      port,
      child: Mutex::new(None),
    })
    .invoke_handler(tauri::generate_handler![
      get_backend_url,
      reveal_in_explorer,
      get_app_data_dir,
      open_app_data_dir
    ])
    .setup(move |app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      if should_auto_spawn {
        let handle = app.handle().clone();
        let state_port = app.state::<BackendState>().port;
        spawn_backend_in_background(handle, state_port);
      }

      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application");

  app.run(|app_handle, event| {
    if let RunEvent::Exit = event {
      let state = app_handle.state::<BackendState>();
      if let Ok(mut guard) = state.child.lock() {
        if let Some(mut child) = guard.take() {
          let _ = child.kill();
          let _ = child.wait();
        }
      }
    }
  });
}
