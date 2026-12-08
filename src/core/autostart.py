import sys
import os
try:
    import winreg
except ImportError:  # Linux test hosts have no registry module.
    winreg = None


class AutoStartManager:
    """Manage Windows auto-start for SnapStick."""

    APP_NAME = "SnapStick"
    REG_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"

    @classmethod
    def get_executable_path(cls) -> str:
        """Get the path to the executable or script."""
        if getattr(sys, 'frozen', False):
            # Running as compiled executable
            return sys.executable
        else:
            # Running as script - use pythonw to avoid console window
            python_path = sys.executable
            # Try to use pythonw instead of python for no console
            pythonw_path = python_path.replace('python.exe', 'pythonw.exe')
            if os.path.exists(pythonw_path):
                python_path = pythonw_path

            script_path = os.path.abspath(os.path.join(
                os.path.dirname(__file__), '..', '..', 'main.py'
            ))
            return f'"{python_path}" "{script_path}"'

    @classmethod
    def is_enabled(cls) -> bool:
        """Check if auto-start is enabled."""
        try:
            key = winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                cls.REG_PATH,
                0,
                winreg.KEY_READ
            )
            try:
                winreg.QueryValueEx(key, cls.APP_NAME)
                return True
            except FileNotFoundError:
                return False
            finally:
                winreg.CloseKey(key)
        except Exception:
            return False

    @classmethod
    def enable(cls) -> bool:
        """Enable auto-start on Windows boot."""
        try:
            key = winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                cls.REG_PATH,
                0,
                winreg.KEY_SET_VALUE
            )
            executable_path = cls.get_executable_path()
            winreg.SetValueEx(key, cls.APP_NAME, 0, winreg.REG_SZ, executable_path)
            winreg.CloseKey(key)
            return True
        except Exception as e:
            print(f"Failed to enable auto-start: {e}")
            return False

    @classmethod
    def disable(cls) -> bool:
        """Disable auto-start."""
        try:
            key = winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                cls.REG_PATH,
                0,
                winreg.KEY_SET_VALUE
            )
            try:
                winreg.DeleteValue(key, cls.APP_NAME)
            except FileNotFoundError:
                pass  # Already disabled
            winreg.CloseKey(key)
            return True
        except Exception as e:
            print(f"Failed to disable auto-start: {e}")
            return False

    @classmethod
    def toggle(cls) -> bool:
        """Toggle auto-start and return new state."""
        if cls.is_enabled():
            cls.disable()
            return False
        else:
            cls.enable()
            return True
