class Styles:
    CLOSE_BUTTON = """
        QPushButton {
            background: rgba(0, 0, 0, 0.6);
            color: white;
            border: none;
            border-radius: 10px;
            font-size: 12px;
            font-weight: bold;
            min-width: 20px;
            max-width: 20px;
            min-height: 20px;
            max-height: 20px;
        }
        QPushButton:hover {
            background: rgba(220, 53, 69, 0.9);
        }
        QPushButton:pressed {
            background: rgba(200, 35, 51, 1.0);
        }
    """

    SCREENSHOT_CONTAINER = """
        QFrame {
            background: white;
            border: 1px solid rgba(0, 0, 0, 0.2);
            border-radius: 8px;
        }
    """

    TRAY_MENU = """
        QMenu {
            background-color: #ffffff;
            border: 1px solid #cccccc;
            border-radius: 4px;
            padding: 4px;
        }
        QMenu::item {
            padding: 6px 20px;
            border-radius: 2px;
        }
        QMenu::item:selected {
            background-color: #e3f2fd;
        }
        QMenu::separator {
            height: 1px;
            background: #e0e0e0;
            margin: 4px 8px;
        }
    """
