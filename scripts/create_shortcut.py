"""Create a Windows shortcut for SnapStick with the custom icon."""
import os
import sys

def create_shortcut():
    try:
        import win32com.client
    except ImportError:
        print("Installing pywin32...")
        os.system(f"{sys.executable} -m pip install pywin32")
        import win32com.client

    # Paths
    script_dir = os.path.dirname(os.path.abspath(__file__))
    project_dir = os.path.dirname(script_dir)

    vbs_path = os.path.join(project_dir, "SnapStick.vbs")
    icon_path = os.path.join(project_dir, "resources", "icon.ico")

    # Create shortcut on Desktop (handle OneDrive Desktop)
    desktop = os.path.join(os.path.expanduser("~"), "OneDrive", "Desktop")
    if not os.path.exists(desktop):
        desktop = os.path.join(os.path.expanduser("~"), "Desktop")
    shortcut_path = os.path.join(desktop, "SnapStick.lnk")

    # Also create one in the project folder
    project_shortcut_path = os.path.join(project_dir, "SnapStick.lnk")

    shell = win32com.client.Dispatch("WScript.Shell")

    for path in [shortcut_path, project_shortcut_path]:
        shortcut = shell.CreateShortCut(path)
        shortcut.TargetPath = vbs_path
        shortcut.WorkingDirectory = project_dir
        shortcut.IconLocation = icon_path
        shortcut.Description = "SnapStick - Screenshot Tool"
        shortcut.save()
        print(f"Created shortcut: {path}")

if __name__ == "__main__":
    create_shortcut()
