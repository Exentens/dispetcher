# app.py — полная версия со всеми функциями + корзина, position, soft-delete, сводки, модуль сводок
# ============================================================

from flask import Flask, jsonify, request, send_file, send_from_directory, session, redirect, url_for, render_template_string, Response
from flask_cors import CORS
import sqlite3
import os
import socket
import traceback
import json
from datetime import datetime, timedelta
import hashlib
import secrets
from functools import wraps
import openpyxl
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from io import BytesIO
from cryptography.fernet import Fernet
import base64
import mimetypes
from urllib.parse import quote
import gzip
from io import BytesIO as IOStream

app = Flask(__name__, 
            static_folder='static',
            template_folder='.')
app.secret_key = '8f9a3d7e2b1c4056a9e8d7c6b5a4938271605f4e3d2c1b0a9f8e7d6c5b4a3928'
CORS(app, supports_credentials=True)

# ======================================================
#  СЖАТИЕ GZIP ДЛЯ ВСЕХ ОТВЕТОВ
# ======================================================
@app.after_request
def after_request(response):
    if response.status_code in (204, 301, 302, 303, 304, 307, 308):
        return response
    if response.direct_passthrough:
        return response
    if response.mimetype and ('image' in response.mimetype or 'binary' in response.mimetype or 'octet-stream' in response.mimetype):
        return response
    if response.headers.get('Content-Encoding'):
        return response
    accept_encoding = request.headers.get('Accept-Encoding', '').lower()
    if 'gzip' not in accept_encoding:
        return response
    try:
        data = response.get_data()
        if data and len(data) > 256:
            compressed = gzip.compress(data, compresslevel=6)
            if len(compressed) < len(data):
                response.set_data(compressed)
                response.headers['Content-Encoding'] = 'gzip'
                response.headers['Content-Length'] = str(len(compressed))
                response.headers['Vary'] = 'Accept-Encoding'
    except Exception as e:
        print(f"⚠️ Gzip compression error: {e}")
        pass
    return response

# ======================================================
#  ШИФРОВАНИЕ (только для расшифровки старых сообщений)
# ======================================================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
KEY_FILE = os.path.join(BASE_DIR, 'encryption.key')

def load_or_create_key():
    if os.path.exists(KEY_FILE):
        with open(KEY_FILE, 'rb') as f:
            return f.read()
    else:
        key = Fernet.generate_key()
        with open(KEY_FILE, 'wb') as f:
            f.write(key)
        return key

ENCRYPTION_KEY = load_or_create_key()
cipher = Fernet(ENCRYPTION_KEY)

def decrypt_text(encrypted):
    if not encrypted:
        return ''
    try:
        if not encrypted.startswith('gAAAAAB'):
            return encrypted
        return cipher.decrypt(encrypted.encode()).decode()
    except:
        return encrypted

# ======================================================
#  ПУТИ К БАЗАМ ДАННЫХ
# ======================================================

DB_PATH = os.path.join(BASE_DIR, 'accidents.db')
DB_TRANSPORT_PATH = os.path.join(BASE_DIR, 'autotransport.db')
DB_USERS_PATH = os.path.join(BASE_DIR, 'users.db')

# ======================================================
#  ФУНКЦИИ ПОДКЛЮЧЕНИЯ К БД (с оптимизацией)
# ======================================================

def _configure_sqlite_connection(conn):
    """
    Единая настройка SQLite для всех БД — ускорение чтения
    и защита от блокировок при параллельных запросах.
    ВАЖНО: foreign_keys НЕ включаем — может ломать legacy данные.
    """
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA busy_timeout=10000")
        conn.execute("PRAGMA temp_store=MEMORY")
        conn.execute("PRAGMA cache_size=-65536")
        try:
            conn.execute("PRAGMA mmap_size=268435456")
        except sqlite3.OperationalError:
            pass
    except Exception as e:
        print(f"⚠️ SQLite PRAGMA warning: {e}")
    return conn


def get_db():
    try:
        if not os.path.exists(DB_PATH):
            os.makedirs(os.path.dirname(DB_PATH) if os.path.dirname(DB_PATH) else '.', exist_ok=True)
        conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=10.0)
        _configure_sqlite_connection(conn)
        return conn
    except Exception as e:
        print(f"❌ Ошибка подключения к БД инцидентов: {e}")
        raise

def get_transport_db():
    try:
        if not os.path.exists(DB_TRANSPORT_PATH):
            os.makedirs(os.path.dirname(DB_TRANSPORT_PATH) if os.path.dirname(DB_TRANSPORT_PATH) else '.', exist_ok=True)
        conn = sqlite3.connect(DB_TRANSPORT_PATH, check_same_thread=False, timeout=10.0)
        _configure_sqlite_connection(conn)
        return conn
    except Exception as e:
        print(f"❌ Ошибка подключения к БД транспорта: {e}")
        raise

def get_users_db():
    try:
        if not os.path.exists(DB_USERS_PATH):
            os.makedirs(os.path.dirname(DB_USERS_PATH) if os.path.dirname(DB_USERS_PATH) else '.', exist_ok=True)
        conn = sqlite3.connect(DB_USERS_PATH, check_same_thread=False, timeout=10.0)
        _configure_sqlite_connection(conn)
        return conn
    except Exception as e:
        print(f"❌ Ошибка подключения к БД пользователей: {e}")
        raise

def diagnose_db(db_path, db_name):
    try:
        if not os.path.exists(db_path):
            print(f"❌ {db_name} не найдена: {db_path}")
            return False
        conn = sqlite3.connect(db_path)
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table'")
        tables = cursor.fetchall()
        print(f"\n📋 {db_name} — СТРУКТУРА:")
        if not tables:
            print("   ⚠️ Нет таблиц в БД")
        else:
            for table in tables:
                table_name = table[0]
                cursor.execute(f"SELECT COUNT(*) FROM {table_name}")
                count = cursor.fetchone()[0]
                print(f"   📊 {table_name}: {count} записей")
                cursor.execute(f"PRAGMA table_info({table_name})")
                columns = cursor.fetchall()
                print(f"   📋 Колонки: {', '.join([col[1] for col in columns])}")
        conn.close()
        return True
    except Exception as e:
        print(f"❌ Ошибка диагностики {db_name}: {e}")
        return False

def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except:
        return "127.0.0.1"

# ======================================================
#  ПРОВЕРКА И СОЗДАНИЕ ТАБЛИЦ С ИНДЕКСАМИ
# ======================================================

def check_and_fix_incidents_table():
    """Создаёт/мигрирует таблицу accidents, добавляет deleted_at/deleted_by для корзины."""
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='accidents'")
        if not cursor.fetchone():
            print("🔄 Создание таблицы accidents...")
            cursor.execute('''
                CREATE TABLE accidents (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    start_date TEXT,
                    start_time TEXT,
                    address TEXT,
                    object TEXT,
                    reason TEXT,
                    end_date TEXT,
                    end_time TEXT,
                    priority TEXT DEFAULT 'medium',
                    failure TEXT,
                    fix_type TEXT,
                    created_by INTEGER,
                    deleted_at TEXT DEFAULT NULL,
                    deleted_by INTEGER DEFAULT NULL
                )
            ''')
            conn.commit()
            print("✅ Таблица accidents создана")
            now = datetime.now()
            date_str = now.strftime('%d.%m.%Y')
            time_str = now.strftime('%H:%M')
            cursor.execute("""
                INSERT INTO accidents (start_date, start_time, address, object, reason, priority, created_by) 
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (date_str, time_str, "ул. Советская, д. 15", "Тепловые сети", "Прорыв трубы", "high", 1))
            cursor.execute("""
                INSERT INTO accidents (start_date, start_time, address, object, reason, priority, created_by) 
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (date_str, time_str, "пр. Ленина, д. 42", "Водоканал", "Нет воды", "medium", 1))
            cursor.execute("""
                INSERT INTO accidents (start_date, start_time, address, object, reason, priority, created_by) 
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (date_str, time_str, "ул. Пушкина, д. 7", "Канализация", "Засор", "low", 1))
            cursor.execute("""
                INSERT INTO accidents (start_date, start_time, address, object, reason, end_date, end_time, failure, fix_type, priority, created_by) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (date_str, time_str, "пер. Садовый, д. 3", "Электрические сети", "Обрыв провода", 
                  date_str, time_str, "Провод заменён", "Постоянное", "high", 1))
            conn.commit()
            print("✅ Тестовые инциденты добавлены")
        else:
            print("✅ Таблица accidents уже существует")
        cursor.execute("PRAGMA table_info(accidents)")
        existing = [col[1] for col in cursor.fetchall()]
        required = ['object','end_date','end_time','priority','failure','fix_type','created_by']
        for col in required:
            if col not in existing:
                print(f"🔄 Добавление колонки {col}...")
                cursor.execute(f"ALTER TABLE accidents ADD COLUMN {col} TEXT")
        # Колонки корзины
        if 'deleted_at' not in existing:
            print("🔄 Добавление колонки deleted_at (корзина)...")
            cursor.execute("ALTER TABLE accidents ADD COLUMN deleted_at TEXT DEFAULT NULL")
        if 'deleted_by' not in existing:
            print("🔄 Добавление колонки deleted_by (корзина)...")
            cursor.execute("ALTER TABLE accidents ADD COLUMN deleted_by INTEGER DEFAULT NULL")

        # Индексы
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_accidents_end_date ON accidents(end_date)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_accidents_start_date ON accidents(start_date)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_accidents_object ON accidents(object)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_accidents_created_by ON accidents(created_by)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_accidents_deleted_at ON accidents(deleted_at)")

        # Автоочистка корзины (старше 30 дней)
        try:
            cutoff = (datetime.now() - timedelta(days=30)).isoformat()
            cursor.execute("DELETE FROM accidents WHERE deleted_at IS NOT NULL AND deleted_at < ?", (cutoff,))
            deleted_count = cursor.rowcount
            if deleted_count and deleted_count > 0:
                print(f"🧹 Автоочистка корзины: удалено {deleted_count} инцидентов старше 30 дней")
        except Exception as e:
            print(f"⚠️ Ошибка автоочистки корзины: {e}")

        conn.commit()
        conn.close()
        return True
    except Exception as e:
        print(f"❌ Ошибка в инцидентах: {e}")
        traceback.print_exc()
        return False

def check_and_fix_transport_tables():
    """Транспорт + миграция drivers.phone и drivers.created_at."""
    try:
        conn = sqlite3.connect(DB_TRANSPORT_PATH)
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='vehicles'")
        if not cursor.fetchone():
            print("🔄 Создание таблицы vehicles...")
            cursor.execute('''
                CREATE TABLE vehicles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    number TEXT,
                    driver_id INTEGER,
                    status TEXT DEFAULT 'в_гараже',
                    notes TEXT,
                    updated_at TEXT
                )
            ''')
            print("✅ Таблица vehicles создана")
        else:
            print("✅ Таблица vehicles уже существует")
            cursor.execute("PRAGMA table_info(vehicles)")
            existing = [col[1] for col in cursor.fetchall()]
            for col in ['number','driver_id','status','notes','updated_at']:
                if col not in existing:
                    cursor.execute(f"ALTER TABLE vehicles ADD COLUMN {col} TEXT")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_vehicles_status ON vehicles(status)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_vehicles_driver_id ON vehicles(driver_id)")

        # DRIVERS — миграция phone/created_at
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='drivers'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE drivers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    phone TEXT,
                    created_at TEXT
                )
            ''')
            print("✅ Таблица drivers создана")
        else:
            print("✅ Таблица drivers уже существует")
            cursor.execute("PRAGMA table_info(drivers)")
            existing = [col[1] for col in cursor.fetchall()]
            if 'phone' not in existing:
                print("🔄 Добавление колонки phone в drivers...")
                cursor.execute("ALTER TABLE drivers ADD COLUMN phone TEXT")
            if 'created_at' not in existing:
                print("🔄 Добавление колонки created_at в drivers...")
                cursor.execute("ALTER TABLE drivers ADD COLUMN created_at TEXT")

        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='transport_history'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE transport_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    vehicle_id INTEGER,
                    vehicle_name TEXT,
                    driver TEXT,
                    status TEXT,
                    notes TEXT,
                    timestamp TEXT,
                    date TEXT,
                    time TEXT,
                    duration TEXT,
                    duration_minutes INTEGER,
                    previous_status TEXT
                )
            ''')
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='planned_trips'")
        if not cursor.fetchone():
            print("🔄 Создание таблицы planned_trips...")
            cursor.execute('''
                CREATE TABLE planned_trips (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    date TEXT,
                    time TEXT,
                    vehicle_id INTEGER,
                    driver_id INTEGER,
                    comment TEXT,
                    done INTEGER DEFAULT 0,
                    created_at TEXT
                )
            ''')
            print("✅ Таблица planned_trips создана")
        else:
            print("✅ Таблица planned_trips уже существует")
            cursor.execute("PRAGMA table_info(planned_trips)")
            existing = [col[1] for col in cursor.fetchall()]
            required = ['date','time','vehicle_id','driver_id','comment','done','created_at']
            for col in required:
                if col not in existing:
                    print(f"🔄 Добавление колонки {col} в planned_trips...")
                    cursor.execute(f"ALTER TABLE planned_trips ADD COLUMN {col} TEXT")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_planned_date ON planned_trips(date)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_planned_done ON planned_trips(done)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_planned_vehicle_id ON planned_trips(vehicle_id)")

        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='archive_trips'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE archive_trips (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    trip_id INTEGER,
                    date TEXT,
                    time TEXT,
                    vehicle TEXT,
                    driver TEXT,
                    comment TEXT,
                    status TEXT,
                    created_at TEXT
                )
            ''')
        cursor.execute("SELECT COUNT(*) FROM vehicles")
        if cursor.fetchone()[0] == 0:
            now = datetime.now().strftime('%d.%m.%Y %H:%M')
            cursor.execute("INSERT OR IGNORE INTO drivers (name, phone, created_at) VALUES (?, ?, ?)", ("Иванов И.И.","+7-999-123-45-67",now))
            cursor.execute("INSERT OR IGNORE INTO drivers (name, phone, created_at) VALUES (?, ?, ?)", ("Петров П.П.","+7-999-234-56-78",now))
            cursor.execute("INSERT OR IGNORE INTO drivers (name, phone, created_at) VALUES (?, ?, ?)", ("Сидоров С.С.","+7-999-345-67-89",now))
            cursor.execute("SELECT id FROM drivers WHERE name='Иванов И.И.'")
            d1 = cursor.fetchone()[0]
            cursor.execute("SELECT id FROM drivers WHERE name='Петров П.П.'")
            d2 = cursor.fetchone()[0]
            cursor.execute("SELECT id FROM drivers WHERE name='Сидоров С.С.'")
            d3 = cursor.fetchone()[0]
            cursor.execute("INSERT INTO vehicles (name, number, driver_id, status, notes, updated_at) VALUES (?,?,?,?,?,?)",
                          ("ГАЗель NEXT","А123ВВ 11",d1,"в_работе","Работает на линии",now))
            cursor.execute("INSERT INTO vehicles (name, number, driver_id, status, notes, updated_at) VALUES (?,?,?,?,?,?)",
                          ("УАЗ Патриот","В456СС 11",d2,"ожидание","Ожидает загрузки",now))
            cursor.execute("INSERT INTO vehicles (name, number, driver_id, status, notes, updated_at) VALUES (?,?,?,?,?,?)",
                          ("Lada Largus","С789ТТ 11",None,"в_гараже","В гараже на ТО",now))
            cursor.execute("INSERT INTO vehicles (name, number, driver_id, status, notes, updated_at) VALUES (?,?,?,?,?,?)",
                          ("КАМАЗ-5320","Х012УУ 11",d3,"ремонт","Ремонт двигателя",now))
        conn.commit()
        conn.close()
        return True
    except Exception as e:
        print(f"❌ Ошибка транспорта: {e}")
        traceback.print_exc()
        return False

def check_and_fix_users_table():
    """users + position + все остальные таблицы (включая summaries и модуль сводок)."""
    try:
        conn = sqlite3.connect(DB_USERS_PATH)
        cursor = conn.cursor()
        # users
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    display_name TEXT,
                    role TEXT DEFAULT 'Наблюдатель',
                    position TEXT,
                    created_at TEXT,
                    last_login TEXT
                )
            ''')
            admin_hash = hashlib.sha256("admin123".encode()).hexdigest()
            cursor.execute("INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)",
                           ("admin", admin_hash, "Администратор", "Администратор", datetime.now().isoformat()))
        else:
            cursor.execute("PRAGMA table_info(users)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'position' not in cols:
                print("🔄 Добавление колонки position в users...")
                cursor.execute("ALTER TABLE users ADD COLUMN position TEXT")
            cursor.execute("SELECT COUNT(*) FROM users WHERE username='admin'")
            if cursor.fetchone()[0] == 0:
                admin_hash = hashlib.sha256("admin123".encode()).hexdigest()
                cursor.execute("INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)",
                               ("admin", admin_hash, "Администратор", "Администратор", datetime.now().isoformat()))
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)")

        # user_activity_log
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='user_activity_log'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE user_activity_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    username TEXT,
                    action TEXT NOT NULL,
                    target_type TEXT,
                    target_id INTEGER,
                    details TEXT,
                    ip_address TEXT,
                    user_agent TEXT,
                    created_at TEXT NOT NULL
                )
            ''')
            print("✅ Таблица user_activity_log создана")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_activity_user ON user_activity_log(user_id)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_activity_created ON user_activity_log(created_at)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_activity_action ON user_activity_log(action)")

        # notes
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='notes'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE notes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    text TEXT NOT NULL,
                    note_date TEXT,
                    color TEXT,
                    user_id INTEGER,
                    created_at TEXT,
                    visibility TEXT DEFAULT 'all',
                    pinned INTEGER DEFAULT 0,
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(notes)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'user_id' not in cols:
                cursor.execute("ALTER TABLE notes ADD COLUMN user_id INTEGER REFERENCES users(id)")
            if 'created_at' not in cols:
                cursor.execute("ALTER TABLE notes ADD COLUMN created_at TEXT")
            if 'visibility' not in cols:
                cursor.execute("ALTER TABLE notes ADD COLUMN visibility TEXT DEFAULT 'all'")
            if 'pinned' not in cols:
                cursor.execute("ALTER TABLE notes ADD COLUMN pinned INTEGER DEFAULT 0")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_notes_user_id ON notes(user_id)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_notes_visibility ON notes(visibility)")

        # chats
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='chats'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE chats (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT,
                    type TEXT DEFAULT 'private',
                    created_at TEXT,
                    avatar TEXT
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(chats)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'avatar' not in cols:
                cursor.execute("ALTER TABLE chats ADD COLUMN avatar TEXT")

        # chat_members
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_members'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE chat_members (
                    chat_id INTEGER,
                    user_id INTEGER,
                    joined_at TEXT,
                    FOREIGN KEY (chat_id) REFERENCES chats(id),
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
            ''')
        # messages
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='messages'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    chat_id INTEGER,
                    user_id INTEGER,
                    text TEXT,
                    created_at TEXT,
                    read_at TEXT,
                    image_data BLOB,
                    image_name TEXT,
                    deleted INTEGER DEFAULT 0,
                    important INTEGER DEFAULT 0,
                    forwarded_from INTEGER,
                    reply_to INTEGER,
                    report TEXT,
                    edited_at TEXT,
                    FOREIGN KEY (chat_id) REFERENCES chats(id),
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(messages)")
            cols = [c[1] for c in cursor.fetchall()]
            for col in ['deleted', 'important', 'forwarded_from', 'reply_to', 'report', 'edited_at']:
                if col not in cols:
                    cursor.execute(f"ALTER TABLE messages ADD COLUMN {col} TEXT DEFAULT NULL")
            if 'image_data' not in cols:
                cursor.execute("ALTER TABLE messages ADD COLUMN image_data BLOB")
            if 'image_name' not in cols:
                cursor.execute("ALTER TABLE messages ADD COLUMN image_name TEXT")

        # favorites
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='favorites'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE favorites (
                    user_id INTEGER,
                    message_id INTEGER,
                    added_at TEXT,
                    FOREIGN KEY (user_id) REFERENCES users(id),
                    FOREIGN KEY (message_id) REFERENCES messages(id)
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(favorites)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'added_at' not in cols:
                cursor.execute("ALTER TABLE favorites ADD COLUMN added_at TEXT")

        # reports
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='reports'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    reporter_id INTEGER,
                    message_id INTEGER,
                    reason TEXT,
                    created_at TEXT,
                    status TEXT DEFAULT 'новая',
                    FOREIGN KEY (reporter_id) REFERENCES users(id),
                    FOREIGN KEY (message_id) REFERENCES messages(id)
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(reports)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'status' not in cols:
                cursor.execute("ALTER TABLE reports ADD COLUMN status TEXT DEFAULT 'новая'")

        # Создаём чаты "Избранное" для всех пользователей
        cursor.execute("SELECT id FROM users")
        users = cursor.fetchall()
        for user in users:
            user_id = user['id']
            cursor.execute('''
                SELECT c.id FROM chats c
                JOIN chat_members cm ON c.id = cm.chat_id
                WHERE c.type = 'self' AND cm.user_id = ?
            ''', (user_id,))
            if not cursor.fetchone():
                now = datetime.now().isoformat()
                cursor.execute("INSERT INTO chats (name, type, created_at) VALUES (?, ?, ?)",
                               ('Избранное', 'self', now))
                chat_id = cursor.lastrowid
                cursor.execute("INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)",
                               (chat_id, user_id, now))
                print(f"✅ Создан чат 'Избранное' для пользователя {user_id}")

        # Чат "Жалобы" для администратора
        cursor.execute("SELECT id FROM users WHERE role = 'Администратор' LIMIT 1")
        admin = cursor.fetchone()
        if admin:
            admin_id = admin['id']
            cursor.execute('''
                SELECT c.id FROM chats c
                JOIN chat_members cm ON c.id = cm.chat_id
                WHERE c.type = 'reports' AND cm.user_id = ?
            ''', (admin_id,))
            if not cursor.fetchone():
                now = datetime.now().isoformat()
                cursor.execute("INSERT INTO chats (name, type, created_at) VALUES (?, ?, ?)",
                               ('Жалобы', 'reports', now))
                chat_id = cursor.lastrowid
                cursor.execute("INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)",
                               (chat_id, admin_id, now))
                cursor.execute("SELECT id FROM users WHERE id != ?", (admin_id,))
                others = cursor.fetchall()
                for u in others:
                    cursor.execute("INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)",
                                   (chat_id, u['id'], now))

        # requests
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='requests'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE requests (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    description TEXT,
                    status TEXT DEFAULT 'новая',
                    priority TEXT DEFAULT 'средний',
                    due_date TEXT,
                    created_by INTEGER,
                    assigned_to INTEGER,
                    created_at TEXT,
                    updated_at TEXT,
                    FOREIGN KEY (created_by) REFERENCES users(id),
                    FOREIGN KEY (assigned_to) REFERENCES users(id)
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(requests)")
            existing_cols = [col[1] for col in cursor.fetchall()]
            if 'priority' not in existing_cols:
                cursor.execute("ALTER TABLE requests ADD COLUMN priority TEXT DEFAULT 'средний'")
            if 'due_date' not in existing_cols:
                cursor.execute("ALTER TABLE requests ADD COLUMN due_date TEXT")

        # request_files
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='request_files'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE request_files (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_id INTEGER,
                    filename TEXT,
                    file_data BLOB,
                    file_size INTEGER,
                    uploaded_at TEXT,
                    uploaded_by INTEGER,
                    FOREIGN KEY (request_id) REFERENCES requests(id),
                    FOREIGN KEY (uploaded_by) REFERENCES users(id)
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(request_files)")
            existing_cols = [col[1] for col in cursor.fetchall()]
            if 'file_data' not in existing_cols:
                cursor.execute("ALTER TABLE request_files ADD COLUMN file_data BLOB")
            if 'uploaded_at' not in existing_cols:
                cursor.execute("ALTER TABLE request_files ADD COLUMN uploaded_at TEXT")
            if 'uploaded_by' not in existing_cols:
                cursor.execute("ALTER TABLE request_files ADD COLUMN uploaded_by INTEGER REFERENCES users(id)")
            if 'file_size' not in existing_cols:
                cursor.execute("ALTER TABLE request_files ADD COLUMN file_size INTEGER")

        # request_notes
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='request_notes'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE request_notes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_id INTEGER,
                    text TEXT,
                    action TEXT,
                    recipient_id INTEGER,
                    created_by INTEGER,
                    created_at TEXT,
                    FOREIGN KEY (request_id) REFERENCES requests(id),
                    FOREIGN KEY (created_by) REFERENCES users(id),
                    FOREIGN KEY (recipient_id) REFERENCES users(id)
                )
            ''')
        else:
            cursor.execute("PRAGMA table_info(request_notes)")
            existing_cols = [col[1] for col in cursor.fetchall()]
            if 'action' not in existing_cols:
                cursor.execute("ALTER TABLE request_notes ADD COLUMN action TEXT")
            if 'recipient_id' not in existing_cols:
                cursor.execute("ALTER TABLE request_notes ADD COLUMN recipient_id INTEGER REFERENCES users(id)")

        # incident_logs
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='incident_logs'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE incident_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    incident_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    username TEXT,
                    action TEXT NOT NULL,
                    details TEXT,
                    created_at TEXT,
                    FOREIGN KEY (incident_id) REFERENCES accidents(id),
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
            ''')
            print("✅ Таблица incident_logs создана")
        else:
            cursor.execute("PRAGMA table_info(incident_logs)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'details' not in cols:
                cursor.execute("ALTER TABLE incident_logs ADD COLUMN details TEXT")
            if 'created_at' not in cols:
                cursor.execute("ALTER TABLE incident_logs ADD COLUMN created_at TEXT")
            if 'username' not in cols:
                cursor.execute("ALTER TABLE incident_logs ADD COLUMN username TEXT")

        # settings
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE settings (
                    key TEXT PRIMARY KEY,
                    value TEXT
                )
            ''')
        default_modules = {
            'module_chat_enabled': '1',
            'module_requests_enabled': '1',
            'module_reports_enabled': '1',
            'module_summaries_enabled': '1'
        }
        for key, val in default_modules.items():
            cursor.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (key, val))

        # report_templates
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='report_templates'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE report_templates (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    name TEXT,
                    filters TEXT,
                    created_at TEXT,
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
            ''')

        # ======================= СВОДКИ (summaries) =======================
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='summaries'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE summaries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT,
                    description TEXT,
                    filename TEXT,
                    file_data BLOB,
                    file_size INTEGER,
                    uploaded_by INTEGER,
                    created_at TEXT,
                    FOREIGN KEY (uploaded_by) REFERENCES users(id)
                )
            ''')
            print("✅ Таблица summaries создана")
        else:
            print("✅ Таблица summaries уже существует")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_summaries_created ON summaries(created_at)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_summaries_uploaded_by ON summaries(uploaded_by)")

        conn.commit()
        conn.close()
        return True
    except Exception as e:
        print(f"❌ Ошибка в users.db: {e}")
        traceback.print_exc()
        return False

# ======================================================
#  ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ДЛЯ ТРАНСПОРТА
# ======================================================

def format_duration(minutes):
    if minutes is None or minutes < 0:
        return '—'
    if minutes == 0:
        return '0м'
    days = minutes // 1440
    hours = (minutes % 1440) // 60
    mins = minutes % 60
    parts = []
    if days > 0: parts.append(f"{days}д")
    if hours > 0: parts.append(f"{hours}ч")
    if mins > 0 or not parts: parts.append(f"{mins}м")
    return ' '.join(parts)

def calculate_duration(start_ts, end_ts):
    if not start_ts or not end_ts:
        return None, None
    try:
        start = datetime.fromisoformat(start_ts)
        end = datetime.fromisoformat(end_ts)
        if end <= start:
            return None, None
        minutes = int((end - start).total_seconds() / 60)
        return minutes, format_duration(minutes)
    except:
        return None, None

def add_history_record(conn, cursor, vehicle_id, vehicle_name, driver, status, notes, previous_status=None):
    now_iso = datetime.now().isoformat()
    now_date = datetime.now().strftime('%d.%m.%Y')
    now_time = datetime.now().strftime('%H:%M')
    cursor.execute("SELECT id, timestamp FROM transport_history WHERE vehicle_id = ? ORDER BY timestamp DESC LIMIT 1", (vehicle_id,))
    last = cursor.fetchone()
    if last:
        dur_min, dur_fmt = calculate_duration(last['timestamp'], now_iso)
        if dur_fmt:
            cursor.execute("UPDATE transport_history SET duration = ?, duration_minutes = ? WHERE id = ?", (dur_fmt, dur_min, last['id']))
    cursor.execute('''
        INSERT INTO transport_history (vehicle_id, vehicle_name, driver, status, notes, timestamp, date, time, duration, duration_minutes, previous_status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ''', (vehicle_id, vehicle_name, driver, status, notes, now_iso, now_date, now_time, '—', None, previous_status))

# ======================================================
#  ФУНКЦИИ ДЛЯ ИСТОРИИ ИНЦИДЕНТОВ
# ======================================================

def log_incident_action(incident_id, user_id, action, details=None):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='incident_logs'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE IF NOT EXISTS incident_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    incident_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    username TEXT,
                    action TEXT NOT NULL,
                    details TEXT,
                    created_at TEXT,
                    FOREIGN KEY (incident_id) REFERENCES accidents(id),
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
            ''')
            conn.commit()
        cursor.execute("SELECT display_name, username FROM users WHERE id = ?", (user_id,))
        user = cursor.fetchone()
        username = user['display_name'] if user and user['display_name'] else user['username'] if user else 'Неизвестный'
        now = datetime.now().isoformat()
        cursor.execute("""
            INSERT INTO incident_logs (incident_id, user_id, username, action, details, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (incident_id, user_id, username, action, details, now))
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"❌ Ошибка при логировании действия инцидента: {e}")
        traceback.print_exc()

def get_incident_diff(old, new):
    changes = []
    field_names = {
        'address': 'адрес',
        'object': 'объект',
        'reason': 'причина',
        'start_date': 'дата начала',
        'start_time': 'время начала',
        'end_date': 'дата окончания',
        'end_time': 'время окончания',
        'failure': 'выполненные работы',
        'fix_type': 'тип устранения'
    }
    for key, label in field_names.items():
        old_val = old.get(key, '') or '—'
        new_val = new.get(key, '') or '—'
        if old_val != new_val:
            changes.append(f"{label}: было '{old_val}', стало '{new_val}'")
    if changes:
        return "Изменены: " + "; ".join(changes)
    return "Изменения не обнаружены"

# ======================================================
#  ЛОГИРОВАНИЕ АКТИВНОСТИ ПОЛЬЗОВАТЕЛЕЙ
# ======================================================

def log_user_activity(user_id, username, action, target_type=None, target_id=None, details=None):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        try:
            ip_address = request.remote_addr if request else None
            user_agent = (request.headers.get('User-Agent', '') or '')[:300] if request else None
        except Exception:
            ip_address = None
            user_agent = None
        now = datetime.now().isoformat()
        cursor.execute("""
            INSERT INTO user_activity_log 
                (user_id, username, action, target_type, target_id, details, ip_address, user_agent, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (user_id, username, action, target_type, target_id, details, ip_address, user_agent, now))
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"⚠️ log_user_activity error: {e}")

# ======================================================
#  ЭКСПОРТ EXCEL — ЕДИНЫЙ СТИЛЬ
# ======================================================

def style_excel_worksheet(ws, headers, num_rows, col_widths=None, header_row=1):
    try:
        from openpyxl.worksheet.properties import PageSetupProperties
        from openpyxl.worksheet.page import PageMargins
    except ImportError:
        PageSetupProperties = None
        PageMargins = None

    from openpyxl.utils import get_column_letter

    header_font = Font(name='Times New Roman', size=11, bold=True, color='FFFFFF')
    body_font = Font(name='Times New Roman', size=11)
    header_align = Alignment(horizontal='center', vertical='center', wrap_text=True)
    body_align = Alignment(horizontal='left', vertical='center', wrap_text=True)
    header_fill = PatternFill(start_color='1A4A8A', end_color='1A4A8A', fill_type='solid')
    thin = Side(style='thin', color='000000')
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=header_row, column=col_idx)
        cell.font = header_font
        cell.alignment = header_align
        cell.fill = header_fill
        cell.border = border

    body_fill_alt = PatternFill(start_color='F2F6FB', end_color='F2F6FB', fill_type='solid')
    for row_idx in range(header_row + 1, header_row + num_rows + 1):
        use_alt = ((row_idx - header_row) % 2 == 0)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.font = body_font
            cell.alignment = body_align
            cell.border = border
            if use_alt:
                cell.fill = body_fill_alt

    last_col = get_column_letter(len(headers))
    last_row = header_row + num_rows
    ws.auto_filter.ref = f"A{header_row}:{last_col}{last_row}"

    ws.page_setup.orientation = 'landscape'
    ws.page_setup.paperSize = 9
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    if PageSetupProperties:
        ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    if PageMargins:
        ws.page_margins = PageMargins(left=0.3, right=0.3, top=0.4, bottom=0.4, header=0.2, footer=0.2)

    ws.freeze_panes = ws.cell(row=header_row + 1, column=1)
    ws.row_dimensions[header_row].height = 32

    if col_widths:
        for i, w in enumerate(col_widths, start=1):
            ws.column_dimensions[get_column_letter(i)].width = w

# ======================================================
#  ДЕКОРАТОРЫ
# ======================================================

def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'user_id' not in session:
            return redirect('/login')
        return f(*args, **kwargs)
    return decorated

def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'user_id' not in session:
            return redirect('/login')
        if session.get('role') != 'Администратор':
            return jsonify({'error': 'Доступ запрещён'}), 403
        return f(*args, **kwargs)
    return decorated

def is_module_enabled(module_key):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT value FROM settings WHERE key = ?", (module_key,))
        row = cursor.fetchone()
        conn.close()
        if row and row['value'] == '1':
            return True
        return True
    except:
        return True

def module_required(module_key):
    def decorator(f):
        @wraps(f)
        def decorated(*args, **kwargs):
            if not is_module_enabled(module_key):
                return jsonify({'error': 'Модуль отключён администратором'}), 403
            return f(*args, **kwargs)
        return decorated
    return decorator

def get_current_user():
    if 'user_id' not in session:
        return None
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, username, display_name, role, COALESCE(position, '') as position FROM users WHERE id = ?", (session['user_id'],))
        user = cursor.fetchone()
        conn.close()
        return dict(user) if user else None
    except:
        return None

def can_manage_notes():
    role = session.get('role', 'Наблюдатель')
    return role in ('Администратор', 'Диспетчер')

# ======================================================
#  СТРАНИЦЫ
# ======================================================

@app.route('/')
def index():
    if 'user_id' in session:
        response = send_file('index.html')
        response.headers['Cache-Control'] = 'no-cache, must-revalidate'
        return response
    return redirect('/login')

@app.route('/login')
def login_page():
    response = send_file('static/components/pages/login.html')
    response.headers['Cache-Control'] = 'no-cache, must-revalidate'
    return response

@app.route('/logout')
def logout():
    try:
        if 'user_id' in session:
            log_user_activity(session['user_id'], session.get('display_name') or session.get('username'), 'logout', None, None, 'Выход из системы')
    except Exception:
        pass
    session.clear()
    return redirect('/login')

@app.route('/admin')
@login_required
def admin():
    if session.get('role') != 'Администратор':
        return "Доступ запрещён", 403
    try:
        response = send_file('static/components/pages/admin.html')
        response.headers['Cache-Control'] = 'no-cache, must-revalidate'
        return response
    except:
        return "Админ-панель в разработке"

@app.route('/static/<path:path>')
def static_files(path):
    response = send_from_directory('static', path)
    response.headers['Cache-Control'] = 'public, max-age=86400'
    return response

@app.route('/components/pages/<path:path>')
def page_components(path):
    response = send_from_directory('static/components/pages', path)
    response.headers['Cache-Control'] = 'no-cache, must-revalidate'
    return response

# ======================================================
#  API: АВТОРИЗАЦИЯ
# ======================================================

@app.route('/api/auth/login', methods=['POST'])
def api_login():
    try:
        data = request.json
        username = data.get('username', '').strip()
        password = data.get('password', '').strip()
        if not username or not password:
            return jsonify({'error': 'Введите логин и пароль'}), 400
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE username = ?", (username,))
        user = cursor.fetchone()
        conn.close()
        if not user:
            return jsonify({'error': 'Пользователь не найден'}), 401
        if user['password_hash'] != hashlib.sha256(password.encode()).hexdigest():
            return jsonify({'error': 'Неверный пароль'}), 401
        session['user_id'] = user['id']
        session['username'] = user['username']
        session['display_name'] = user['display_name'] or user['username']
        session['role'] = user['role']
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("UPDATE users SET last_login = ? WHERE id = ?", (datetime.now().isoformat(), user['id']))
        conn.commit()
        conn.close()
        log_user_activity(user['id'], user['display_name'] or user['username'], 'login', None, None, f"Вход в систему (роль: {user['role']})")
        return jsonify({'success': True, 'user': {
            'id': user['id'],
            'username': user['username'],
            'display_name': user['display_name'] or user['username'],
            'role': user['role'],
            'position': user['position'] if 'position' in user.keys() and user['position'] else ''
        }})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/auth/me')
def api_me():
    user = get_current_user()
    if user:
        return jsonify(user)
    return jsonify({'error': 'Не авторизован'}), 401

# ======================================================
#  API: АКТИВНОСТЬ ПОЛЬЗОВАТЕЛЕЙ
# ======================================================

@app.route('/api/activity/log', methods=['POST'])
@login_required
def api_log_activity():
    try:
        data = request.json or {}
        user = get_current_user()
        if not user:
            return jsonify({'error': 'Not authenticated'}), 401
        log_user_activity(
            user['id'],
            user.get('display_name') or user.get('username'),
            data.get('action', 'unknown'),
            data.get('target_type'),
            data.get('target_id'),
            data.get('details')
        )
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/activity')
@admin_required
def api_get_activity():
    try:
        user_id = request.args.get('user_id')
        action = request.args.get('action')
        date_from = request.args.get('date_from')
        date_to = request.args.get('date_to')
        limit = int(request.args.get('limit', 500))
        limit = min(max(limit, 1), 2000)

        conn = get_users_db()
        cursor = conn.cursor()

        conditions = []
        params = []
        if user_id and user_id != 'all':
            conditions.append("user_id = ?")
            params.append(user_id)
        if action and action != 'all':
            conditions.append("action = ?")
            params.append(action)
        if date_from:
            conditions.append("created_at >= ?")
            params.append(date_from + 'T00:00:00')
        if date_to:
            conditions.append("created_at <= ?")
            params.append(date_to + 'T23:59:59')

        where = " WHERE " + " AND ".join(conditions) if conditions else ""
        query = f"SELECT * FROM user_activity_log {where} ORDER BY created_at DESC LIMIT ?"
        cursor.execute(query, params + [limit])
        rows = cursor.fetchall()

        today = datetime.now().strftime('%Y-%m-%d')
        cursor.execute("SELECT COUNT(*) FROM user_activity_log WHERE created_at >= ?", (today + 'T00:00:00',))
        today_count = cursor.fetchone()[0]

        week_ago = (datetime.now() - timedelta(days=7)).isoformat()
        cursor.execute("SELECT COUNT(DISTINCT user_id) FROM user_activity_log WHERE created_at >= ?", (week_ago,))
        unique_users = cursor.fetchone()[0]

        cursor.execute("SELECT COUNT(*) FROM user_activity_log")
        total_count = cursor.fetchone()[0]

        cursor.execute(
            "SELECT username, COUNT(*) as cnt FROM user_activity_log WHERE created_at >= ? GROUP BY user_id ORDER BY cnt DESC LIMIT 1",
            (week_ago,)
        )
        top_row = cursor.fetchone()
        top_user = top_row['username'] if top_row else '—'
        top_count = top_row['cnt'] if top_row else 0

        cursor.execute("SELECT DISTINCT user_id, username FROM user_activity_log WHERE user_id IS NOT NULL ORDER BY username")
        user_list = [{'id': r['user_id'], 'name': r['username']} for r in cursor.fetchall()]

        conn.close()
        return jsonify({
            'logs': [dict(r) for r in rows],
            'stats': {
                'today': today_count,
                'unique_users_7d': unique_users,
                'total': total_count,
                'top_user': top_user,
                'top_count': top_count
            },
            'users': user_list
        })
    except Exception as e:
        print(f"❌ Ошибка в /api/activity: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/activity/export-excel')
@admin_required
def export_activity_excel():
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM user_activity_log ORDER BY created_at DESC LIMIT 10000")
        rows = cursor.fetchall()
        conn.close()

        if not rows:
            return jsonify({'error': 'Нет данных'}), 400

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Активность"
        headers = ['ID', 'Дата и время', 'Пользователь', 'Действие', 'Объект', 'ID объекта', 'Детали', 'IP-адрес']

        action_map = {
            'login': 'Вход', 'logout': 'Выход',
            'view_page': 'Просмотр страницы', 'view_incident': 'Просмотр инцидента',
            'view_note': 'Просмотр заметки',
            'create_incident': 'Создание инцидента', 'edit_incident': 'Редактирование инцидента',
            'delete_incident': 'Удаление инцидента', 'close_incident': 'Закрытие инцидента',
            'restore_incident': 'Восстановление инцидента',
            'permanent_delete_incident': 'Полное удаление инцидента',
            'cleanup_trash': 'Очистка корзины',
            'create_note': 'Создание заметки', 'edit_note': 'Редактирование заметки', 'delete_note': 'Удаление заметки',
            'pin_note': 'Закрепление заметки',
            'create_vehicle': 'Создание транспорта', 'edit_vehicle': 'Редактирование транспорта', 'delete_vehicle': 'Удаление транспорта',
            'create_driver': 'Создание водителя', 'edit_driver': 'Редактирование водителя', 'delete_driver': 'Удаление водителя',
            'start_trip': 'Запуск поездки',
            'create_user': 'Создание пользователя', 'edit_user': 'Редактирование пользователя', 'delete_user': 'Удаление пользователя',
            'create_request': 'Создание заявки', 'edit_request': 'Редактирование заявки', 'delete_request': 'Удаление заявки',
            'send_message': 'Отправка сообщения',
            'create_chat': 'Создание чата', 'delete_chat': 'Удаление чата',
            'change_password': 'Смена пароля',
            'toggle_module': 'Изменение модуля',
            'change_setting': 'Изменение настроек',
            'upload_summary': 'Загрузка сводки',
            'delete_summary': 'Удаление сводки'
        }

        for col, h in enumerate(headers, 1):
            ws.cell(row=1, column=col, value=h)

        for i, row in enumerate(rows, 2):
            d = dict(row)
            ws.cell(row=i, column=1, value=d.get('id', ''))
            try:
                dt = datetime.fromisoformat(d.get('created_at', ''))
                ws.cell(row=i, column=2, value=dt.strftime('%d.%m.%Y %H:%M:%S'))
            except:
                ws.cell(row=i, column=2, value=d.get('created_at', ''))
            ws.cell(row=i, column=3, value=d.get('username', '') or '')
            ws.cell(row=i, column=4, value=action_map.get(d.get('action', ''), d.get('action', '') or ''))
            ws.cell(row=i, column=5, value=d.get('target_type', '') or '')
            ws.cell(row=i, column=6, value=d.get('target_id', '') or '')
            ws.cell(row=i, column=7, value=d.get('details', '') or '')
            ws.cell(row=i, column=8, value=d.get('ip_address', '') or '')

        style_excel_worksheet(ws, headers, len(rows), col_widths=[6, 20, 22, 26, 16, 12, 50, 16])

        out = BytesIO()
        wb.save(out)
        out.seek(0)
        return send_file(out, as_attachment=True, download_name=f'user_activity_{datetime.now().strftime("%Y%m%d_%H%M")}.xlsx',
                         mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    except Exception as e:
        print(f"❌ Ошибка экспорта активности: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: ПОЛЬЗОВАТЕЛИ (админка)
# ======================================================

@app.route('/api/users')
@admin_required
def get_users():
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT id, username, display_name, role, COALESCE(position, '') as position, created_at, last_login FROM users ORDER BY id")
    rows = cursor.fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])

@app.route('/api/users', methods=['POST'])
@admin_required
def create_user():
    data = request.json
    username = data.get('username','').strip()
    password = data.get('password','').strip()
    display_name = data.get('display_name','').strip()
    role = data.get('role','Наблюдатель')
    position = data.get('position','').strip()
    if not username or not password:
        return jsonify({'error': 'Логин и пароль обязательны'}), 400
    conn = get_users_db()
    cursor = conn.cursor()
    if cursor.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone():
        conn.close()
        return jsonify({'error': 'Такой пользователь уже есть'}), 400
    cursor.execute("INSERT INTO users (username, password_hash, display_name, role, position, created_at) VALUES (?,?,?,?,?,?)",
                   (username, hashlib.sha256(password.encode()).hexdigest(), display_name or username, role, position, datetime.now().isoformat()))
    user_id = cursor.lastrowid
    now = datetime.now().isoformat()
    cursor.execute("INSERT INTO chats (name, type, created_at) VALUES (?, ?, ?)",
                   ('Избранное', 'self', now))
    chat_id = cursor.lastrowid
    cursor.execute("INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)",
                   (chat_id, user_id, now))
    conn.commit()
    conn.close()
    log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                      'create_user', 'user', user_id, f"Создан пользователь {username} (роль: {role})")
    return jsonify({'success': True, 'id': user_id})

@app.route('/api/users/<int:user_id>', methods=['PUT'])
@admin_required
def update_user(user_id):
    data = request.json
    username = data.get('username','').strip()
    password = data.get('password','').strip()
    display_name = data.get('display_name','').strip()
    role = data.get('role','Наблюдатель')
    position = data.get('position','').strip()
    if not username:
        return jsonify({'error': 'Логин обязателен'}), 400
    conn = get_users_db()
    cursor = conn.cursor()
    if cursor.execute("SELECT id FROM users WHERE username = ? AND id != ?", (username, user_id)).fetchone():
        conn.close()
        return jsonify({'error': 'Логин уже занят'}), 400
    if password:
        cursor.execute("UPDATE users SET username=?, password_hash=?, display_name=?, role=?, position=? WHERE id=?",
                       (username, hashlib.sha256(password.encode()).hexdigest(), display_name or username, role, position, user_id))
    else:
        cursor.execute("UPDATE users SET username=?, display_name=?, role=?, position=? WHERE id=?",
                       (username, display_name or username, role, position, user_id))
    conn.commit()
    conn.close()
    log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                      'edit_user', 'user', user_id, f"Обновлён пользователь {username} (роль: {role})")
    return jsonify({'success': True})

@app.route('/api/users/<int:user_id>', methods=['DELETE'])
@admin_required
def delete_user(user_id):
    if user_id == session.get('user_id'):
        return jsonify({'error': 'Нельзя удалить себя'}), 400
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT username FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    uname = row['username'] if row else f'id={user_id}'
    cursor.execute("DELETE FROM users WHERE id = ?", (user_id,))
    conn.commit()
    conn.close()
    log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                      'delete_user', 'user', user_id, f"Удалён пользователь {uname}")
    return jsonify({'success': True})

# ======================================================
#  API: ПОЛЬЗОВАТЕЛИ ДЛЯ ЧАТОВ
# ======================================================

@app.route('/api/users/chat-list')
@login_required
@module_required('module_chat_enabled')
def get_users_for_chat():
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT id, username, display_name FROM users WHERE id != ?", (user_id,))
    rows = cursor.fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])

# ======================================================
#  API: ЗАМЕТКИ (только диспетчеры/админы меняют)
# ======================================================

@app.route('/api/notes', methods=['GET'])
@login_required
def get_notes():
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    rows = []
    try:
        cursor.execute("""
            SELECT n.id, n.text, n.note_date, n.color,
                   COALESCE(u.display_name, u.username, 'Неизвестный') as author,
                   u.username as author_username,
                   COALESCE(n.visibility, 'all') as visibility,
                   n.user_id as owner_id,
                   COALESCE(n.pinned, 0) as pinned
            FROM notes n
            LEFT JOIN users u ON n.user_id = u.id
            WHERE COALESCE(n.visibility, 'all') = 'all'
               OR (n.visibility = 'private' AND n.user_id = ?)
            ORDER BY COALESCE(n.pinned, 0) DESC, n.id DESC
        """, (user_id,))
        rows = cursor.fetchall()
    except sqlite3.OperationalError as e:
        print(f"⚠️ Ошибка SQL в /api/notes: {e}")
        try:
            cursor.execute("""
                SELECT id, text, note_date, color,
                       'Пользователь' as author,
                       '' as author_username,
                       COALESCE(visibility, 'all') as visibility,
                       user_id as owner_id,
                       0 as pinned
                FROM notes
                WHERE COALESCE(visibility, 'all') = 'all'
                   OR (visibility = 'private' AND user_id = ?)
                ORDER BY id DESC
            """, (user_id,))
            rows = cursor.fetchall()
        except Exception as e2:
            print(f"❌ Критическая ошибка в /api/notes: {e2}")
            rows = []
    except Exception as e:
        print(f"❌ Ошибка в /api/notes: {e}")
        rows = []
    finally:
        conn.close()
    return jsonify([dict(row) for row in rows])

@app.route('/api/notes', methods=['POST'])
@login_required
def create_note():
    if not can_manage_notes():
        return jsonify({'error': 'Только диспетчеры и администраторы могут создавать заметки'}), 403
    data = request.json
    user_id = session['user_id']
    text = data.get('text','').strip()
    color = data.get('color','#4a8adf')
    visibility = data.get('visibility', 'all')
    pinned = data.get('pinned', 0)
    if not text:
        return jsonify({'error': 'Текст обязателен'}), 400
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("INSERT INTO notes (text, note_date, color, user_id, created_at, visibility, pinned) VALUES (?, ?, ?, ?, ?, ?, ?)",
                   (text, datetime.now().strftime('%d.%m.%Y'), color, user_id, datetime.now().isoformat(), visibility, pinned))
    conn.commit()
    new_id = cursor.lastrowid
    conn.close()
    preview = text[:80] + ('…' if len(text) > 80 else '')
    log_user_activity(user_id, session.get('display_name') or session.get('username'),
                      'create_note', 'note', new_id, f"Создана заметка: {preview}")
    return jsonify({'success': True, 'id': new_id})

@app.route('/api/notes/<int:note_id>', methods=['PUT'])
@login_required
def update_note(note_id):
    if not can_manage_notes():
        return jsonify({'error': 'Только диспетчеры и администраторы могут редактировать заметки'}), 403
    data = request.json
    user_id = session['user_id']
    user_role = session.get('role', 'Наблюдатель')
    text = data.get('text','').strip()
    color = data.get('color', '#4a8adf')
    visibility = data.get('visibility', 'all')
    if not text:
        return jsonify({'error': 'Текст обязателен'}), 400
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT user_id, visibility FROM notes WHERE id = ?", (note_id,))
    note = cursor.fetchone()
    if not note:
        conn.close()
        return jsonify({'error': 'Заметка не найдена'}), 404
    can_edit = (note['visibility'] == 'all') or (note['user_id'] == user_id) or (user_role == 'Администратор')
    if not can_edit:
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute("UPDATE notes SET text = ?, color = ?, visibility = ? WHERE id = ?",
                   (text, color, visibility, note_id))
    conn.commit()
    conn.close()
    preview = text[:80] + ('…' if len(text) > 80 else '')
    log_user_activity(user_id, session.get('display_name') or session.get('username'),
                      'edit_note', 'note', note_id, f"Отредактирована заметка: {preview}")
    return jsonify({'success': True})

@app.route('/api/notes/<int:note_id>', methods=['DELETE'])
@login_required
def delete_note(note_id):
    if not can_manage_notes():
        return jsonify({'error': 'Только диспетчеры и администраторы могут удалять заметки'}), 403
    user_id = session['user_id']
    user_role = session.get('role', 'Наблюдатель')
    conn = None
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT user_id, visibility, text FROM notes WHERE id = ?", (note_id,))
        note = cursor.fetchone()
        if not note:
            return jsonify({'error': 'Заметка не найдена'}), 404
        if note['visibility'] != 'all':
            if note['user_id'] != user_id and user_role != 'Администратор':
                return jsonify({'error': 'Доступ запрещён'}), 403
        preview = (note['text'] or '')[:80]
        cursor.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        conn.commit()
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'delete_note', 'note', note_id, f"Удалена заметка: {preview}")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка удаления заметки {note_id}: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500
    finally:
        if conn:
            conn.close()

@app.route('/api/notes/<int:note_id>/pin', methods=['POST'])
@login_required
def toggle_pin_note(note_id):
    if not can_manage_notes():
        return jsonify({'error': 'Только диспетчеры и администраторы могут закреплять заметки'}), 403
    user_id = session['user_id']
    user_role = session.get('role', 'Наблюдатель')
    conn = None
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT user_id, COALESCE(pinned, 0) as pinned FROM notes WHERE id = ?", (note_id,))
        note = cursor.fetchone()
        if not note:
            return jsonify({'error': 'Заметка не найдена'}), 404
        if note['user_id'] != user_id and user_role != 'Администратор':
            return jsonify({'error': 'Доступ запрещён'}), 403
        cursor.execute("UPDATE notes SET pinned = CASE WHEN COALESCE(pinned, 0) = 1 THEN 0 ELSE 1 END WHERE id = ?", (note_id,))
        conn.commit()
        cursor.execute("SELECT COALESCE(pinned, 0) as pinned FROM notes WHERE id = ?", (note_id,))
        new_state = cursor.fetchone()['pinned']
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'pin_note', 'note', note_id,
                          ('Заметка закреплена' if new_state else 'Заметка откреплена'))
        return jsonify({'success': True, 'pinned': int(new_state)})
    except Exception as e:
        print(f"❌ Ошибка закрепления заметки {note_id}: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500
    finally:
        if conn:
            conn.close()

# ======================================================
#  API: ЧАТЫ
# ======================================================

@app.route('/api/chats', methods=['GET'])
@login_required
@module_required('module_chat_enabled')
def get_chats():
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='chats'")
    if not cursor.fetchone():
        conn.close()
        return jsonify([])
    cursor.execute('''
        SELECT c.*,
               (SELECT COUNT(*) FROM chat_members WHERE chat_id = c.id) as member_count,
               (SELECT text FROM messages WHERE chat_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message
        FROM chats c
        JOIN chat_members cm ON c.id = cm.chat_id
        WHERE cm.user_id = ?
        ORDER BY c.created_at DESC
    ''', (user_id,))
    rows = cursor.fetchall()
    conn.close()
    result = []
    for row in rows:
        d = dict(row)
        if d['type'] == 'private':
            conn2 = get_users_db()
            cursor2 = conn2.cursor()
            cursor2.execute('''
                SELECT u.display_name, u.username FROM chat_members cm
                JOIN users u ON cm.user_id = u.id
                WHERE cm.chat_id = ? AND cm.user_id != ?
            ''', (d['id'], user_id))
            other = cursor2.fetchone()
            if other:
                d['participants'] = other['display_name'] or other['username']
            else:
                d['participants'] = 'Чат'
            conn2.close()
        else:
            d['participants'] = d['name'] or 'Групповой чат'
        result.append(d)
    return jsonify(result)

@app.route('/api/chats', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def create_chat():
    data = request.json
    user_id = session['user_id']
    name = data.get('name','').strip()
    members = data.get('members', [])
    if not members:
        return jsonify({'error': 'Выберите участников'}), 400
    if user_id not in members:
        members.append(user_id)
    members = list(set(members))
    conn = get_users_db()
    cursor = conn.cursor()
    if len(members) == 2:
        other = [m for m in members if m != user_id][0]
        cursor.execute('''
            SELECT chat_id FROM chat_members WHERE user_id IN (?, ?)
            GROUP BY chat_id
            HAVING COUNT(DISTINCT user_id) = 2
        ''', (user_id, other))
        ids = [row['chat_id'] for row in cursor.fetchall()]
        for cid in ids:
            cursor.execute("SELECT COUNT(*) FROM chat_members WHERE chat_id = ?", (cid,))
            if cursor.fetchone()[0] == 2:
                cursor.execute("SELECT type FROM chats WHERE id = ?", (cid,))
                if cursor.fetchone()['type'] == 'private':
                    conn.close()
                    return jsonify({'success': True, 'id': cid, 'existing': True})
    chat_type = 'group' if len(members) > 2 else 'private'
    now = datetime.now().isoformat()
    cursor.execute("INSERT INTO chats (name, type, created_at) VALUES (?, ?, ?)",
                   (name if chat_type == 'group' else None, chat_type, now))
    chat_id = cursor.lastrowid
    for m in members:
        cursor.execute("INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)",
                       (chat_id, m, now))
    conn.commit()
    conn.close()
    log_user_activity(user_id, session.get('display_name') or session.get('username'),
                      'create_chat', 'chat', chat_id,
                      f"Создан чат '{name or 'Личный'}' (тип: {chat_type}, участников: {len(members)})")
    return jsonify({'success': True, 'id': chat_id, 'existing': False})

@app.route('/api/chats/<int:chat_id>', methods=['DELETE'])
@login_required
@module_required('module_chat_enabled')
def delete_chat(chat_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (chat_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute("DELETE FROM messages WHERE chat_id = ?", (chat_id,))
    cursor.execute("DELETE FROM chat_members WHERE chat_id = ?", (chat_id,))
    cursor.execute("DELETE FROM chats WHERE id = ?", (chat_id,))
    conn.commit()
    conn.close()
    log_user_activity(user_id, session.get('display_name') or session.get('username'),
                      'delete_chat', 'chat', chat_id, f"Удалён чат #{chat_id}")
    return jsonify({'success': True})

@app.route('/api/chats/<int:chat_id>/members', methods=['GET'])
@login_required
@module_required('module_chat_enabled')
def get_chat_members(chat_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (chat_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute('''
        SELECT u.id, u.username, u.display_name, u.last_login
        FROM chat_members cm
        JOIN users u ON cm.user_id = u.id
        WHERE cm.chat_id = ?
    ''', (chat_id,))
    rows = cursor.fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])

# ======================================================
#  API: НЕПРОЧИТАННЫЕ СООБЩЕНИЯ
# ======================================================

@app.route('/api/chats/unread')
@login_required
@module_required('module_chat_enabled')
def get_unread_counts():
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT chat_id, COUNT(*) as count
        FROM messages
        WHERE chat_id IN (SELECT chat_id FROM chat_members WHERE user_id = ?)
        AND user_id != ?
        AND read_at IS NULL
        AND (deleted IS NULL OR deleted = 0)
        GROUP BY chat_id
    ''', (user_id, user_id))
    rows = cursor.fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])

@app.route('/api/chats/<int:chat_id>/read', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def mark_chat_read(chat_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (chat_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    now = datetime.now().isoformat()
    cursor.execute('''
        UPDATE messages SET read_at = ?
        WHERE chat_id = ? AND user_id != ? AND read_at IS NULL
    ''', (now, chat_id, user_id))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

# ======================================================
#  API: СООБЩЕНИЯ — РЕДАКТИРОВАНИЕ
# ======================================================

@app.route('/api/messages/<int:message_id>', methods=['PUT'])
@login_required
@module_required('module_chat_enabled')
def edit_message(message_id):
    user_id = session['user_id']
    data = request.json
    text = data.get('text', '').strip()
    if not text:
        return jsonify({'error': 'Текст не может быть пустым'}), 400
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT user_id FROM messages WHERE id = ?", (message_id,))
    msg = cursor.fetchone()
    if not msg:
        conn.close()
        return jsonify({'error': 'Сообщение не найдено'}), 404
    if msg['user_id'] != user_id and session.get('role') != 'Администратор':
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    now = datetime.now().isoformat()
    cursor.execute("UPDATE messages SET text = ?, edited_at = ? WHERE id = ?", (text, now, message_id))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

# ======================================================
#  API: РЕДАКТИРОВАНИЕ ЧАТА (ГРУППОВОГО)
# ======================================================

@app.route('/api/chats/<int:chat_id>', methods=['PUT'])
@login_required
@module_required('module_chat_enabled')
def edit_chat(chat_id):
    user_id = session['user_id']
    data = request.json
    name = data.get('name', '').strip()
    avatar = data.get('avatar', '')
    if not name:
        return jsonify({'error': 'Название чата обязательно'}), 400
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT type FROM chats WHERE id = ?", (chat_id,))
    chat = cursor.fetchone()
    if not chat:
        conn.close()
        return jsonify({'error': 'Чат не найден'}), 404
    if chat['type'] != 'group':
        conn.close()
        return jsonify({'error': 'Только групповые чаты можно редактировать'}), 403
    cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (chat_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute("UPDATE chats SET name = ?, avatar = ? WHERE id = ?", (name, avatar, chat_id))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

# ======================================================
#  API: ИЗОБРАЖЕНИЯ
# ======================================================

@app.route('/api/messages/<int:message_id>/image', methods=['GET'])
@login_required
@module_required('module_chat_enabled')
def get_message_image(message_id):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT image_data, image_name FROM messages WHERE id = ?", (message_id,))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return jsonify({'error': 'Изображение не найдено'}), 404
        if not row['image_data']:
            return jsonify({'error': 'Нет данных изображения'}), 404
        image_name = row['image_name'] or 'image'
        ext = os.path.splitext(image_name)[1].lower()
        mime_map = {
            '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
            '.gif': 'image/gif', '.bmp': 'image/bmp', '.webp': 'image/webp',
            '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.tiff': 'image/tiff',
            '.tif': 'image/tiff', '.heic': 'image/heic', '.heif': 'image/heif'
        }
        mimetype = mime_map.get(ext)
        if not mimetype:
            mimetype, _ = mimetypes.guess_type(image_name)
        if not mimetype:
            mimetype = 'application/octet-stream'
        response = send_file(
            BytesIO(row['image_data']),
            mimetype=mimetype,
            as_attachment=False,
            max_age=86400
        )
        response.headers['Cache-Control'] = 'private, max-age=86400'
        exp_date = (datetime.utcnow() + timedelta(days=1)).strftime('%a, %d %b %Y %H:%M:%S GMT')
        response.headers['Expires'] = exp_date
        return response
    except Exception as e:
        print(f"❌ Ошибка при загрузке изображения {message_id}: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/chats/<int:chat_id>/messages', methods=['GET'])
@login_required
@module_required('module_chat_enabled')
def get_messages(chat_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (chat_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute('''
        SELECT m.*, u.display_name as author,
               (SELECT COUNT(*) FROM favorites WHERE user_id = ? AND message_id = m.id) as favorited
        FROM messages m
        JOIN users u ON m.user_id = u.id
        WHERE m.chat_id = ? AND (m.deleted IS NULL OR m.deleted = 0)
        ORDER BY m.created_at ASC
    ''', (user_id, chat_id))
    rows = cursor.fetchall()
    conn.close()
    result = []
    for row in rows:
        d = dict(row)
        if 'image_data' in d:
            d['has_image'] = d['image_data'] is not None
            del d['image_data']
        d['text'] = decrypt_text(d['text'])
        result.append(d)
    return jsonify(result)

@app.route('/api/chats/<int:chat_id>/messages', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def send_message(chat_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (chat_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    text = request.form.get('text', '').strip()
    file = request.files.get('image')
    if not text and not file:
        return jsonify({'error': 'Нет текста или изображения'}), 400
    image_data = None
    image_name = None
    if file and file.filename:
        image_data = file.read()
        image_name = file.filename
        print(f"📎 Получено изображение: {image_name}, размер: {len(image_data)} байт")
    now = datetime.now().isoformat()
    cursor.execute(
        "INSERT INTO messages (chat_id, user_id, text, created_at, image_data, image_name) VALUES (?, ?, ?, ?, ?, ?)",
        (chat_id, user_id, text, now, image_data, image_name)
    )
    conn.commit()
    conn.close()
    preview = (text or '[изображение]')[:100]
    log_user_activity(user_id, session.get('display_name') or session.get('username'),
                      'send_message', 'chat', chat_id, f"Отправлено сообщение: {preview}")
    return jsonify({'success': True})

# ======================================================
#  API: ОЧИСТКА ИСТОРИИ ЧАТА
# ======================================================

@app.route('/api/chats/<int:chat_id>/clear', methods=['DELETE'])
@login_required
@module_required('module_chat_enabled')
def clear_chat_history(chat_id):
    try:
        user_id = session['user_id']
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (chat_id, user_id))
        if not cursor.fetchone():
            conn.close()
            return jsonify({'error': 'Доступ запрещён'}), 403
        cursor.execute("DELETE FROM messages WHERE chat_id = ?", (chat_id,))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка очистки чата {chat_id}: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: СООБЩЕНИЯ (действия)
# ======================================================

@app.route('/api/messages/<int:message_id>/important', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def toggle_important(message_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT m.id FROM messages m
        JOIN chat_members cm ON m.chat_id = cm.chat_id
        WHERE m.id = ? AND cm.user_id = ?
    ''', (message_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute("UPDATE messages SET important = CASE important WHEN 0 THEN 1 ELSE 0 END WHERE id = ?", (message_id,))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/messages/<int:message_id>/delete', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def delete_message(message_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT user_id FROM messages WHERE id = ?", (message_id,))
    msg = cursor.fetchone()
    if not msg:
        conn.close()
        return jsonify({'error': 'Сообщение не найдено'}), 404
    if msg['user_id'] != user_id and session.get('role') != 'Администратор':
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute("UPDATE messages SET deleted = 1 WHERE id = ?", (message_id,))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/messages/<int:message_id>/forward', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def forward_message(message_id):
    data = request.json
    target_chat_id = data.get('chat_id')
    comment = data.get('comment', '').strip()
    if not target_chat_id:
        return jsonify({'error': 'Не указан чат для пересылки'}), 400
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT user_id, text, image_data, image_name FROM messages WHERE id = ?", (message_id,))
    msg = cursor.fetchone()
    if not msg:
        conn.close()
        return jsonify({'error': 'Сообщение не найдено'}), 404
    cursor.execute("SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?", (target_chat_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    now = datetime.now().isoformat()
    forward_text = msg['text']
    if comment:
        forward_text = f"{comment}\n\n---\n{forward_text}" if forward_text else comment
    cursor.execute('''
        INSERT INTO messages (chat_id, user_id, text, created_at, image_data, image_name, forwarded_from)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', (target_chat_id, user_id, forward_text, now, msg['image_data'], msg['image_name'], message_id))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/messages/<int:message_id>/report', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def report_message(message_id):
    data = request.json
    reason = data.get('reason', '').strip()
    if not reason:
        return jsonify({'error': 'Укажите причину жалобы'}), 400
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT id FROM messages WHERE id = ?", (message_id,))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Сообщение не найдено'}), 404
    cursor.execute("SELECT id FROM chats WHERE type = 'reports' LIMIT 1")
    reports_chat = cursor.fetchone()
    if not reports_chat:
        conn.close()
        return jsonify({'error': 'Чат для жалоб не найден'}), 500
    reports_chat_id = reports_chat['id']
    report_text = f"Жалоба на сообщение #{message_id}\nПричина: {reason}\nОт пользователя: {session['display_name']}"
    now = datetime.now().isoformat()
    cursor.execute('''
        INSERT INTO messages (chat_id, user_id, text, created_at, report)
        VALUES (?, ?, ?, ?, ?)
    ''', (reports_chat_id, user_id, report_text, now, reason))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/messages/bulk-delete', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def bulk_delete_messages():
    data = request.json
    message_ids = data.get('message_ids', [])
    if not message_ids:
        return jsonify({'error': 'Нет сообщений для удаления'}), 400
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    placeholders = ','.join(['?'] * len(message_ids))
    cursor.execute(f"SELECT id, user_id FROM messages WHERE id IN ({placeholders})", message_ids)
    msgs = cursor.fetchall()
    if not msgs:
        conn.close()
        return jsonify({'error': 'Сообщения не найдены'}), 404
    for msg in msgs:
        if msg['user_id'] != user_id and session.get('role') != 'Администратор':
            conn.close()
            return jsonify({'error': f'Нет прав на удаление сообщения {msg["id"]}'}), 403
    cursor.execute(f"UPDATE messages SET deleted = 1 WHERE id IN ({placeholders})", message_ids)
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/messages/bulk-important', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def bulk_important_messages():
    data = request.json
    message_ids = data.get('message_ids', [])
    if not message_ids:
        return jsonify({'error': 'Нет сообщений'}), 400
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    placeholders = ','.join(['?'] * len(message_ids))
    cursor.execute(f"SELECT m.id FROM messages m JOIN chat_members cm ON m.chat_id = cm.chat_id WHERE m.id IN ({placeholders}) AND cm.user_id = ?", message_ids + [user_id])
    allowed = cursor.fetchall()
    if len(allowed) != len(message_ids):
        conn.close()
        return jsonify({'error': 'Доступ запрещён к некоторым сообщениям'}), 403
    cursor.execute(f"UPDATE messages SET important = CASE important WHEN 0 THEN 1 ELSE 0 END WHERE id IN ({placeholders})", message_ids)
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/messages/<int:message_id>/favorite', methods=['POST'])
@login_required
@module_required('module_chat_enabled')
def toggle_favorite(message_id):
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT m.id FROM messages m
        JOIN chat_members cm ON m.chat_id = cm.chat_id
        WHERE m.id = ? AND cm.user_id = ?
    ''', (message_id, user_id))
    if not cursor.fetchone():
        conn.close()
        return jsonify({'error': 'Доступ запрещён'}), 403
    cursor.execute("SELECT 1 FROM favorites WHERE user_id = ? AND message_id = ?", (user_id, message_id))
    exists = cursor.fetchone()
    if exists:
        cursor.execute("DELETE FROM favorites WHERE user_id = ? AND message_id = ?", (user_id, message_id))
        conn.commit()
        conn.close()
        return jsonify({'success': True, 'favorited': False})
    else:
        now = datetime.now().isoformat()
        cursor.execute("INSERT INTO favorites (user_id, message_id, added_at) VALUES (?, ?, ?)", (user_id, message_id, now))
        conn.commit()
        conn.close()
        return jsonify({'success': True, 'favorited': True})

@app.route('/api/favorites')
@login_required
@module_required('module_chat_enabled')
def get_favorites():
    user_id = session['user_id']
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT m.*, u.display_name as author
        FROM favorites f
        JOIN messages m ON f.message_id = m.id
        JOIN users u ON m.user_id = u.id
        WHERE f.user_id = ?
        ORDER BY f.added_at DESC
    ''', (user_id,))
    rows = cursor.fetchall()
    conn.close()
    result = []
    for row in rows:
        d = dict(row)
        if 'image_data' in d:
            d['has_image'] = d['image_data'] is not None
            del d['image_data']
        d['text'] = decrypt_text(d['text'])
        result.append(d)
    return jsonify(result)

# ======================================================
#  API: ЗАЯВКИ (в users.db, защищены модулем заявок)
# ======================================================

@app.route('/api/requests', methods=['GET'])
@login_required
@module_required('module_requests_enabled')
def get_requests():
    try:
        user_id = session['user_id']
        user_role = session.get('role', 'Наблюдатель')
        status = request.args.get('status')
        search = request.args.get('search', '')
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='requests'")
        if not cursor.fetchone():
            conn.close()
            return jsonify([])
        cursor.execute("PRAGMA table_info(requests)")
        existing_cols = [col[1] for col in cursor.fetchall()]
        if 'priority' not in existing_cols:
            cursor.execute("ALTER TABLE requests ADD COLUMN priority TEXT DEFAULT 'средний'")
        if 'due_date' not in existing_cols:
            cursor.execute("ALTER TABLE requests ADD COLUMN due_date TEXT")
        conn.commit()
        query = '''
            SELECT r.*,
                   u1.display_name as author_name,
                   u2.display_name as assignee_name
            FROM requests r
            LEFT JOIN users u1 ON r.created_by = u1.id
            LEFT JOIN users u2 ON r.assigned_to = u2.id
            WHERE 1=1
        '''
        params = []
        if user_role == 'Администратор':
            pass
        elif user_role == 'Диспетчер':
            query += " AND r.created_by IN (SELECT id FROM users WHERE role = 'Диспетчер')"
        else:
            query += ''' AND (r.created_by = ? OR r.assigned_to = ? OR r.id IN (
                SELECT request_id FROM request_notes WHERE recipient_id = ?
            ))'''
            params.extend([user_id, user_id, user_id])
        if status and status != 'all':
            query += " AND r.status = ?"
            params.append(status)
        if search:
            query += " AND (r.title LIKE ? OR r.description LIKE ?)"
            params.append('%' + search + '%')
            params.append('%' + search + '%')
        query += " ORDER BY r.created_at DESC"
        cursor.execute(query, params)
        rows = cursor.fetchall()
        conn.close()
        return jsonify([dict(row) for row in rows])
    except Exception as e:
        print(f"❌ Ошибка в get_requests: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests', methods=['POST'])
@login_required
@module_required('module_requests_enabled')
def create_request():
    try:
        data = request.json
        user_id = session['user_id']
        title = data.get('title', '').strip()
        description = data.get('description', '').strip()
        status = data.get('status', 'новая')
        assigned_to = data.get('assigned_to')
        priority = data.get('priority', 'средний')
        due_date = data.get('due_date', '')
        if not title:
            return jsonify({'error': 'Название обязательно'}), 400
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(requests)")
        existing_cols = [col[1] for col in cursor.fetchall()]
        if 'priority' not in existing_cols:
            cursor.execute("ALTER TABLE requests ADD COLUMN priority TEXT DEFAULT 'средний'")
        if 'due_date' not in existing_cols:
            cursor.execute("ALTER TABLE requests ADD COLUMN due_date TEXT")
        conn.commit()
        now = datetime.now().isoformat()
        cursor.execute('''
            INSERT INTO requests (title, description, status, priority, due_date, created_by, assigned_to, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (title, description, status, priority, due_date, user_id, assigned_to, now, now))
        conn.commit()
        new_id = cursor.lastrowid
        conn.close()
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'create_request', 'request', new_id, f"Создана заявка: {title}")
        return jsonify({'success': True, 'id': new_id})
    except Exception as e:
        print(f"❌ Ошибка в create_request: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>', methods=['GET'])
@login_required
@module_required('module_requests_enabled')
def get_request(request_id):
    try:
        user_id = session['user_id']
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute('''
            SELECT r.*,
                   u1.display_name as author_name,
                   u2.display_name as assignee_name
            FROM requests r
            LEFT JOIN users u1 ON r.created_by = u1.id
            LEFT JOIN users u2 ON r.assigned_to = u2.id
            WHERE r.id = ?
        ''', (request_id,))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return jsonify({'error': 'Не найдено'}), 404
        return jsonify(dict(row))
    except Exception as e:
        print(f"❌ Ошибка в get_request: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>', methods=['PUT'])
@login_required
@module_required('module_requests_enabled')
def update_request(request_id):
    try:
        data = request.json
        user_id = session['user_id']
        title = data.get('title', '').strip()
        description = data.get('description', '').strip()
        status = data.get('status')
        assigned_to = data.get('assigned_to')
        priority = data.get('priority')
        due_date = data.get('due_date', '')
        if not title:
            return jsonify({'error': 'Название обязательно'}), 400
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(requests)")
        existing_cols = [col[1] for col in cursor.fetchall()]
        if 'priority' not in existing_cols:
            cursor.execute("ALTER TABLE requests ADD COLUMN priority TEXT DEFAULT 'средний'")
        if 'due_date' not in existing_cols:
            cursor.execute("ALTER TABLE requests ADD COLUMN due_date TEXT")
        conn.commit()
        now = datetime.now().isoformat()
        cursor.execute('''
            UPDATE requests SET
                title = ?,
                description = ?,
                status = ?,
                priority = ?,
                due_date = ?,
                assigned_to = ?,
                updated_at = ?
            WHERE id = ?
        ''', (title, description, status, priority, due_date, assigned_to, now, request_id))
        conn.commit()
        conn.close()
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'edit_request', 'request', request_id, f"Отредактирована заявка: {title}")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в update_request: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>', methods=['DELETE'])
@login_required
@module_required('module_requests_enabled')
def delete_request(request_id):
    try:
        user_id = session['user_id']
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT created_by, title FROM requests WHERE id = ?", (request_id,))
        row = cursor.fetchone()
        if not row:
            conn.close()
            return jsonify({'error': 'Не найдено'}), 404
        if row['created_by'] != user_id and session.get('role') != 'Администратор':
            conn.close()
            return jsonify({'error': 'Доступ запрещён'}), 403
        title = row['title'] or f'#{request_id}'
        cursor.execute("DELETE FROM requests WHERE id = ?", (request_id,))
        cursor.execute("DELETE FROM request_files WHERE request_id = ?", (request_id,))
        cursor.execute("DELETE FROM request_notes WHERE request_id = ?", (request_id,))
        conn.commit()
        conn.close()
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'delete_request', 'request', request_id, f"Удалена заявка: {title}")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в delete_request: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>/files', methods=['GET'])
@login_required
@module_required('module_requests_enabled')
def get_request_files(request_id):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(request_files)")
        cols = [c[1] for c in cursor.fetchall()]
        has_size = 'file_size' in cols
        select = "id, filename, uploaded_at, uploaded_by"
        if has_size:
            select += ", file_size"
        cursor.execute(f"SELECT {select} FROM request_files WHERE request_id = ?", (request_id,))
        rows = cursor.fetchall()
        conn.close()
        result = []
        for row in rows:
            d = dict(row)
            if not has_size or d.get('file_size') is None:
                d['file_size'] = 0
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ Ошибка в get_request_files: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>/files', methods=['POST'])
@login_required
@module_required('module_requests_enabled')
def upload_request_files(request_id):
    try:
        user_id = session['user_id']
        if 'files' not in request.files:
            return jsonify({'error': 'Нет файлов'}), 400
        files = request.files.getlist('files')
        if not files:
            return jsonify({'error': 'Нет файлов'}), 400
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(request_files)")
        cols = [c[1] for c in cursor.fetchall()]
        has_size = 'file_size' in cols
        now = datetime.now().isoformat()
        for f in files:
            filename = f.filename
            data = f.read()
            size = len(data)
            if has_size:
                cursor.execute('''
                    INSERT INTO request_files (request_id, filename, file_data, file_size, uploaded_at, uploaded_by)
                    VALUES (?, ?, ?, ?, ?, ?)
                ''', (request_id, filename, data, size, now, user_id))
            else:
                cursor.execute('''
                    INSERT INTO request_files (request_id, filename, file_data, uploaded_at, uploaded_by)
                    VALUES (?, ?, ?, ?, ?)
                ''', (request_id, filename, data, now, user_id))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в upload_request_files: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>/files/<int:file_id>', methods=['DELETE'])
@login_required
@module_required('module_requests_enabled')
def delete_request_file(request_id, file_id):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM request_files WHERE id = ? AND request_id = ?", (file_id, request_id))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в delete_request_file: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>/files/<int:file_id>/download', methods=['GET'])
@login_required
@module_required('module_requests_enabled')
def download_request_file(request_id, file_id):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT filename, file_data FROM request_files WHERE id = ? AND request_id = ?", (file_id, request_id))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return jsonify({'error': 'Файл не найден'}), 404
        if not row['file_data']:
            return jsonify({'error': 'Файл повреждён'}), 500
        filename = row['filename'] or 'file'
        # Для PDF, изображений и текста — inline, остальное — на скачивание
        ext = os.path.splitext(filename)[1].lower()
        inline_types = ['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.txt', '.log', '.csv']
        as_attach = ext not in inline_types
        return send_file(BytesIO(row['file_data']), as_attachment=as_attach, download_name=filename)
    except Exception as e:
        print(f"❌ Ошибка в download_request_file: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>/notes', methods=['GET'])
@login_required
@module_required('module_requests_enabled')
def get_request_notes(request_id):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute('''
            SELECT rn.*, u.display_name as author_name, u2.display_name as recipient_name
            FROM request_notes rn
            JOIN users u ON rn.created_by = u.id
            LEFT JOIN users u2 ON rn.recipient_id = u2.id
            WHERE rn.request_id = ?
            ORDER BY rn.created_at ASC
        ''', (request_id,))
        rows = cursor.fetchall()
        conn.close()
        return jsonify([dict(row) for row in rows])
    except Exception as e:
        print(f"❌ Ошибка в get_request_notes: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/requests/<int:request_id>/notes', methods=['POST'])
@login_required
@module_required('module_requests_enabled')
def create_request_note(request_id):
    try:
        data = request.json
        user_id = session['user_id']
        text = data.get('text', '').strip()
        action = data.get('action', 'comment')
        recipient_id = data.get('recipient_id')
        if not text:
            return jsonify({'error': 'Текст заметки обязателен'}), 400
        conn = get_users_db()
        cursor = conn.cursor()
        now = datetime.now().isoformat()
        cursor.execute("""
            INSERT INTO request_notes (request_id, text, action, recipient_id, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (request_id, text, action, recipient_id, user_id, now))
        conn.commit()
        if action == 'approve':
            cursor.execute("UPDATE requests SET status = 'актуальная', updated_at = ? WHERE id = ?", (now, request_id))
        elif action == 'reject':
            cursor.execute("UPDATE requests SET status = 'отклонена', updated_at = ? WHERE id = ?", (now, request_id))
        elif action == 'rework':
            cursor.execute("UPDATE requests SET status = 'на доработке', updated_at = ? WHERE id = ?", (now, request_id))
        elif action == 'assign':
            if recipient_id:
                cursor.execute("UPDATE requests SET assigned_to = ?, updated_at = ? WHERE id = ?", (recipient_id, now, request_id))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в create_request_note: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  ДОПОЛНИТЕЛЬНЫЙ МАРШРУТ ДЛЯ УДАЛЕНИЯ ЗАМЕТОК В ЗАЯВКАХ
# ======================================================
@app.route('/api/request-notes/<int:note_id>', methods=['DELETE'])
@login_required
@module_required('module_requests_enabled')
def delete_request_note(note_id):
    try:
        user_id = session['user_id']
        user_role = session.get('role', 'Наблюдатель')
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT created_by FROM request_notes WHERE id = ?", (note_id,))
        row = cursor.fetchone()
        if row:
            if row['created_by'] != user_id and user_role != 'Администратор':
                conn.close()
                return jsonify({'error': 'Доступ запрещён'}), 403
            cursor.execute("DELETE FROM request_notes WHERE id = ?", (note_id,))
            conn.commit()
            conn.close()
            return jsonify({'success': True})
        cursor.execute("SELECT user_id FROM notes WHERE id = ?", (note_id,))
        note = cursor.fetchone()
        if note:
            if note['user_id'] != user_id and user_role != 'Администратор':
                conn.close()
                return jsonify({'error': 'Доступ запрещён'}), 403
            cursor.execute("DELETE FROM notes WHERE id = ?", (note_id,))
            conn.commit()
            conn.close()
            return jsonify({'success': True})
        conn.close()
        return jsonify({'error': 'Заметка не найдена'}), 404
    except Exception as e:
        print("❌ Ошибка в delete_request_note:", e)
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: ИНЦИДЕНТЫ (с корзиной, soft-delete)
# ======================================================

@app.route('/api/incidents')
@login_required
def get_incidents():
    """Возвращает только НЕ удалённые инциденты."""
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='accidents'")
        if not cursor.fetchone():
            conn.close()
            return jsonify([])
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        has_deleted_at = 'deleted_at' in cols
        select = ['id','start_date','start_time','address','object','reason','end_date','end_time']
        extra = []
        for c in ['priority','failure','fix_type','created_by']:
            if c in cols:
                extra.append(c)
        if 'created_by' in extra:
            extra_without_created = [c for c in extra if c != 'created_by']
            where = "WHERE accidents.deleted_at IS NULL" if has_deleted_at else ""
            query = f"""
                SELECT accidents.id, accidents.start_date, accidents.start_time, accidents.address, 
                       accidents.object, accidents.reason, accidents.end_date, accidents.end_time,
                       {','.join(extra_without_created) if extra_without_created else 'accidents.id'},
                       u.display_name as creator_name
                FROM accidents
                LEFT JOIN users u ON accidents.created_by = u.id
                {where}
                ORDER BY accidents.id DESC
            """
            cursor.execute(query)
            rows = cursor.fetchall()
        else:
            where = "WHERE deleted_at IS NULL" if has_deleted_at else ""
            cursor.execute(f"SELECT {','.join(select+extra)} FROM accidents {where} ORDER BY id DESC")
            rows = cursor.fetchall()
        conn.close()
        result = []
        for row in rows:
            d = dict(row)
            d['status'] = 'closed' if (d.get('end_date') and d.get('end_time')) else 'active'
            if 'priority' not in d: d['priority'] = 'medium'
            if 'failure' not in d: d['failure'] = ''
            if 'fix_type' not in d: d['fix_type'] = ''
            if 'creator_name' not in d: d['creator_name'] = 'Неизвестный'
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ Ошибка в get_incidents: {e}")
        traceback.print_exc()
        return jsonify([])

@app.route('/api/incidents/trash')
@admin_required
def get_incidents_trash():
    """Корзина — только для администратора."""
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        if 'deleted_at' not in cols:
            conn.close()
            return jsonify([])

        query = """
            SELECT a.id, a.start_date, a.start_time, a.address, a.object, a.reason,
                   a.end_date, a.end_time, a.priority, a.failure, a.fix_type,
                   a.deleted_at, a.deleted_by,
                   COALESCE(du.display_name, du.username, 'Неизвестный') as deleted_by_name,
                   COALESCE(cu.display_name, cu.username, 'Неизвестный') as creator_name
            FROM accidents a
            LEFT JOIN users du ON a.deleted_by = du.id
            LEFT JOIN users cu ON a.created_by = cu.id
            WHERE a.deleted_at IS NOT NULL
            ORDER BY a.deleted_at DESC
        """
        cursor.execute(query)
        rows = cursor.fetchall()
        conn.close()
        result = []
        now = datetime.now()
        for row in rows:
            d = dict(row)
            try:
                deleted_dt = datetime.fromisoformat(d['deleted_at'])
                d['days_left'] = max(0, 30 - (now - deleted_dt).days)
            except:
                d['days_left'] = 30
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ trash: {e}")
        traceback.print_exc()
        return jsonify([])

@app.route('/api/incidents/<int:incident_id>/restore', methods=['POST'])
@admin_required
def restore_incident(incident_id):
    """Восстановление из корзины."""
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        if 'deleted_at' not in cols:
            conn.close()
            return jsonify({'error': 'Корзина не поддерживается'}), 400
        cursor.execute("SELECT id, address FROM accidents WHERE id = ? AND deleted_at IS NOT NULL", (incident_id,))
        row = cursor.fetchone()
        if not row:
            conn.close()
            return jsonify({'error': 'Инцидент не найден в корзине'}), 404
        cursor.execute("UPDATE accidents SET deleted_at = NULL, deleted_by = NULL WHERE id = ?", (incident_id,))
        conn.commit()
        conn.close()
        user_id = session['user_id']
        log_incident_action(incident_id, user_id, 'restored', f"Восстановлен из корзины: {row['address']}")
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'restore_incident', 'incident', incident_id, f"Восстановлен инцидент #{incident_id}")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ restore: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents/<int:incident_id>/permanent', methods=['DELETE'])
@admin_required
def permanent_delete_incident(incident_id):
    """Полное удаление из корзины."""
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, address FROM accidents WHERE id = ?", (incident_id,))
        row = cursor.fetchone()
        if not row:
            conn.close()
            return jsonify({'error': 'Не найден'}), 404
        address = row['address'] or f'#{incident_id}'
        cursor.execute("DELETE FROM accidents WHERE id = ?", (incident_id,))
        conn.commit()
        conn.close()
        user_id = session['user_id']
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'permanent_delete_incident', 'incident', incident_id,
                          f"Удалён навсегда: {address}")
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents/trash/cleanup', methods=['POST'])
@admin_required
def cleanup_trash():
    """Очистка всей корзины."""
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT COUNT(*) FROM accidents WHERE deleted_at IS NOT NULL")
        count = cursor.fetchone()[0]
        cursor.execute("DELETE FROM accidents WHERE deleted_at IS NOT NULL")
        conn.commit()
        conn.close()
        user_id = session['user_id']
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'cleanup_trash', 'incident', None, f"Очищена корзина: {count} инцидентов")
        return jsonify({'success': True, 'deleted': count})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents', methods=['POST'])
@login_required
def create_incident():
    try:
        data = request.json
        user_id = session['user_id']
        conn = get_db()
        cursor = conn.cursor()
        now = datetime.now()
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        base = ['start_date','start_time','address','object','reason']
        vals = [data.get('start_date', now.strftime('%d.%m.%Y')),
                data.get('start_time', now.strftime('%H:%M')),
                data.get('address',''),
                data.get('object',''),
                data.get('reason','')]
        extra = []
        if 'priority' in cols:
            extra.append('priority')
            vals.append(data.get('priority','medium'))
        if 'failure' in cols:
            extra.append('failure')
            vals.append(data.get('failure',''))
        if 'fix_type' in cols:
            extra.append('fix_type')
            vals.append(data.get('fix_type',''))
        if 'created_by' in cols:
            extra.append('created_by')
            vals.append(user_id)
        cols_str = ','.join(base+extra)
        placeholders = ','.join(['?']*len(vals))
        cursor.execute(f"INSERT INTO accidents ({cols_str}) VALUES ({placeholders})", vals)
        conn.commit()
        new_id = cursor.lastrowid
        conn.close()
        details = f"Создан инцидент: {data.get('address', '')}, {data.get('object', '')}"
        log_incident_action(new_id, user_id, 'created', details)
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'create_incident', 'incident', new_id, details)
        return jsonify({'success': True, 'id': new_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents/<int:incident_id>/close', methods=['POST'])
@login_required
def close_incident(incident_id):
    try:
        data = request.json
        user_id = session['user_id']
        conn = get_db()
        cursor = conn.cursor()
        now = datetime.now()
        end_date = data.get('end_date', now.strftime('%d.%m.%Y'))
        end_time = data.get('end_time', now.strftime('%H:%M'))
        failure = data.get('failure','')
        fix_type = data.get('fix_type','')
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        set_clause = "end_date = ?, end_time = ?"
        params = [end_date, end_time]
        if 'failure' in cols:
            set_clause += ", failure = ?"
            params.append(failure)
        if 'fix_type' in cols:
            set_clause += ", fix_type = ?"
            params.append(fix_type)
        params.append(incident_id)
        cursor.execute(f"UPDATE accidents SET {set_clause} WHERE id = ?", params)
        conn.commit()
        conn.close()
        details = f"Закрыт инцидент. Выполненные работы: {failure}, Тип устранения: {fix_type}"
        log_incident_action(incident_id, user_id, 'closed', details)
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'close_incident', 'incident', incident_id, details)
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents/<int:incident_id>', methods=['DELETE'])
@login_required
def delete_incident(incident_id):
    """Soft-delete: переносит в корзину."""
    try:
        user_id = session['user_id']
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, address FROM accidents WHERE id = ?", (incident_id,))
        row = cursor.fetchone()
        if not row:
            conn.close()
            return jsonify({'error': 'Инцидент не найден'}), 404
        address = row['address'] or f'#{incident_id}'

        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        if 'deleted_at' in cols:
            now_iso = datetime.now().isoformat()
            if 'deleted_by' in cols:
                cursor.execute("UPDATE accidents SET deleted_at = ?, deleted_by = ? WHERE id = ?",
                               (now_iso, user_id, incident_id))
            else:
                cursor.execute("UPDATE accidents SET deleted_at = ? WHERE id = ?", (now_iso, incident_id))
        else:
            cursor.execute("DELETE FROM accidents WHERE id = ?", (incident_id,))
        conn.commit()
        conn.close()
        log_incident_action(incident_id, user_id, 'deleted', 'Перемещён в корзину')
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'delete_incident', 'incident', incident_id, f"Перемещён в корзину: {address}")
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents/<int:incident_id>/update', methods=['POST'])
@login_required
def update_incident(incident_id):
    try:
        data = request.json
        user_id = session['user_id']
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM accidents WHERE id = ?", (incident_id,))
        old_row = cursor.fetchone()
        if not old_row:
            conn.close()
            return jsonify({'error': 'Инцидент не найден'}), 404
        old_data = dict(old_row)
        cursor.execute("PRAGMA table_info(accidents)")
        existing_cols = [col[1] for col in cursor.fetchall()]
        base = ['address','object','reason','start_date','start_time','end_date','end_time']
        optional = ['priority', 'failure', 'fix_type']
        set_parts = []
        params = []
        new_data = {}
        for col in base:
            if col in existing_cols:
                set_parts.append(f"{col}=?")
                val = data.get(col, '')
                params.append(val)
                new_data[col] = val
        for col in optional:
            if col in existing_cols:
                set_parts.append(f"{col}=?")
                val = data.get(col, '')
                params.append(val)
                new_data[col] = val
        if not set_parts:
            conn.close()
            return jsonify({'error': 'Нет доступных колонок для обновления'}), 400
        set_clause = ', '.join(set_parts)
        params.append(incident_id)
        query = f"UPDATE accidents SET {set_clause} WHERE id = ?"
        cursor.execute(query, params)
        conn.commit()
        conn.close()
        diff_str = get_incident_diff(old_data, new_data)
        if diff_str != "Изменения не обнаружены":
            log_incident_action(incident_id, user_id, 'updated', diff_str)
        else:
            log_incident_action(incident_id, user_id, 'updated', 'Изменения не обнаружены (возможно, только приоритет)')
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'edit_incident', 'incident', incident_id, diff_str)
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в update_incident: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents/<int:incident_id>/history', methods=['GET'])
@login_required
def get_incident_history(incident_id):
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='incident_logs'")
        if not cursor.fetchone():
            conn.close()
            return jsonify([])
        cursor.execute("PRAGMA table_info(incident_logs)")
        cols = [c[1] for c in cursor.fetchall()]
        select_cols = ['id', 'user_id', 'action', 'created_at']
        if 'username' in cols:
            select_cols.append('username')
        else:
            select_cols.append("'' as username")
        if 'details' in cols:
            select_cols.append('details')
        else:
            select_cols.append("'' as details")
        query = f"""
            SELECT {','.join(select_cols)}
            FROM incident_logs
            WHERE incident_id = ?
            ORDER BY created_at ASC
        """
        cursor.execute(query, (incident_id,))
        rows = cursor.fetchall()
        conn.close()
        result = []
        for row in rows:
            d = dict(row)
            try:
                dt = datetime.fromisoformat(d['created_at'])
                d['created_at'] = dt.strftime('%d.%m.%Y %H:%M:%S')
            except:
                pass
            action_map = {
                'created': 'Создание',
                'closed': 'Закрытие',
                'updated': 'Редактирование',
                'deleted': 'Удаление',
                'restored': 'Восстановление'
            }
            d['action_label'] = action_map.get(d['action'], d['action'])
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ Ошибка получения истории: {e}")
        traceback.print_exc()
        return jsonify([])

# ======================================================
#  API: СТАТИСТИКА
# ======================================================

@app.route('/api/stats')
@login_required
def get_stats():
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        where = "WHERE deleted_at IS NULL" if 'deleted_at' in cols else ""
        cursor.execute(f"SELECT COUNT(*) FROM accidents {where}")
        total = cursor.fetchone()[0]
        cond_active = "end_date IS NULL OR end_date='' OR end_time IS NULL OR end_time=''"
        if where:
            cursor.execute(f"SELECT COUNT(*) FROM accidents WHERE {cond_active} AND deleted_at IS NULL")
        else:
            cursor.execute(f"SELECT COUNT(*) FROM accidents WHERE {cond_active}")
        active = cursor.fetchone()[0]
        conn.close()
        return jsonify({'total': total, 'active': active, 'closed': total-active})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/incidents/export-excel')
@login_required
def export_incidents_excel():
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        has_deleted = 'deleted_at' in cols
        where = "WHERE deleted_at IS NULL" if has_deleted else ""
        cursor.execute(f"SELECT * FROM accidents {where} ORDER BY id DESC")
        rows = cursor.fetchall()
        conn.close()
        if not rows:
            return jsonify({'error': 'Нет данных'}), 400

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Инциденты"
        headers = ['ID', 'Дата начала', 'Время начала', 'Адрес', 'Объект', 'Причина',
                   'Дата окончания', 'Время окончания', 'Выполненные работы',
                   'Тип устранения', 'Статус']

        for col, h in enumerate(headers, 1):
            ws.cell(row=1, column=col, value=h)

        for i, row in enumerate(rows, 2):
            d = dict(row)
            status = 'Закрыт' if (d.get('end_date') and d.get('end_time')) else 'Активен'
            ws.cell(row=i, column=1, value=d.get('id', ''))
            ws.cell(row=i, column=2, value=d.get('start_date', ''))
            ws.cell(row=i, column=3, value=d.get('start_time', ''))
            ws.cell(row=i, column=4, value=d.get('address', ''))
            ws.cell(row=i, column=5, value=d.get('object', ''))
            ws.cell(row=i, column=6, value=d.get('reason', ''))
            ws.cell(row=i, column=7, value=d.get('end_date', ''))
            ws.cell(row=i, column=8, value=d.get('end_time', ''))
            ws.cell(row=i, column=9, value=d.get('failure', ''))
            ws.cell(row=i, column=10, value=d.get('fix_type', ''))
            ws.cell(row=i, column=11, value=status)

        style_excel_worksheet(
            ws, headers, len(rows),
            col_widths=[6, 13, 11, 30, 18, 32, 13, 11, 32, 15, 11]
        )

        out = BytesIO()
        wb.save(out)
        out.seek(0)
        return send_file(out, as_attachment=True,
                         download_name=f'incidents_{datetime.now().strftime("%Y%m%d_%H%M")}.xlsx',
                         mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    except Exception as e:
        print(f"❌ Ошибка экспорта инцидентов: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: ТРАНСПОРТ
# ======================================================

@app.route('/api/vehicles')
@login_required
def get_vehicles():
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute('''
            SELECT v.*, d.name as driver_name
            FROM vehicles v
            LEFT JOIN drivers d ON v.driver_id = d.id
            ORDER BY v.id DESC
        ''')
        rows = cursor.fetchall()
        conn.close()
        result = []
        for row in rows:
            d = dict(row)
            d['driver'] = d.pop('driver_name', '') or ''
            if d.get('updated_at'):
                try:
                    d['updated_at'] = datetime.fromisoformat(d['updated_at']).strftime('%d.%m.%Y %H:%M')
                except:
                    pass
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ Ошибка в get_vehicles: {e}")
        traceback.print_exc()
        return jsonify([])

@app.route('/api/drivers')
@login_required
def get_drivers():
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM drivers ORDER BY id")
        rows = cursor.fetchall()
        conn.close()
        result = []
        for row in rows:
            d = dict(row)
            if 'phone' in d and d['phone'] is None:
                d['phone'] = ''
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ Ошибка в get_drivers: {e}")
        traceback.print_exc()
        return jsonify([])

@app.route('/api/drivers', methods=['POST'])
@admin_required
def create_driver():
    try:
        data = request.json
        name = (data.get('name') or '').strip()
        phone = (data.get('phone') or '').strip()
        custom_id = data.get('id')
        if not name:
            return jsonify({'error': 'Имя обязательно'}), 400
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(drivers)")
        dcols = [c[1] for c in cursor.fetchall()]
        if 'phone' not in dcols:
            cursor.execute("ALTER TABLE drivers ADD COLUMN phone TEXT")
        if custom_id is not None and str(custom_id).strip() != '':
            try:
                custom_id = int(custom_id)
            except:
                conn.close()
                return jsonify({'error': 'ID должен быть целым числом'}), 400
            if cursor.execute("SELECT id FROM drivers WHERE id = ?", (custom_id,)).fetchone():
                conn.close()
                return jsonify({'error': f'ID {custom_id} уже занят'}), 400
            cursor.execute("INSERT INTO drivers (id, name, phone, created_at) VALUES (?, ?, ?, ?)",
                           (custom_id, name, phone, datetime.now().isoformat()))
            new_id = custom_id
        else:
            cursor.execute("INSERT INTO drivers (name, phone, created_at) VALUES (?, ?, ?)",
                           (name, phone, datetime.now().isoformat()))
            new_id = cursor.lastrowid
        conn.commit()
        conn.close()
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          'create_driver', 'driver', new_id, f"Создан водитель: {name}")
        return jsonify({'success': True, 'id': new_id})
    except Exception as e:
        print(f"❌ Ошибка в create_driver: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/drivers/<int:driver_id>', methods=['PUT'])
@admin_required
def update_driver(driver_id):
    try:
        data = request.json
        name = (data.get('name') or '').strip()
        phone = (data.get('phone') or '').strip()
        new_id = data.get('id')
        if not name:
            return jsonify({'error': 'Имя обязательно'}), 400
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(drivers)")
        dcols = [c[1] for c in cursor.fetchall()]
        if 'phone' not in dcols:
            cursor.execute("ALTER TABLE drivers ADD COLUMN phone TEXT")

        existing = cursor.execute("SELECT id FROM drivers WHERE id = ?", (driver_id,)).fetchone()
        if not existing:
            conn.close()
            return jsonify({'error': 'Водитель не найден'}), 404

        try:
            new_id_int = int(new_id) if new_id is not None and str(new_id).strip() != '' else None
        except:
            conn.close()
            return jsonify({'error': 'ID должен быть целым числом'}), 400

        if new_id_int is not None and new_id_int != driver_id:
            if cursor.execute("SELECT id FROM drivers WHERE id = ?", (new_id_int,)).fetchone():
                conn.close()
                return jsonify({'error': f'ID {new_id_int} уже занят'}), 400
            cursor.execute("UPDATE drivers SET id = ?, name = ?, phone = ? WHERE id = ?",
                           (new_id_int, name, phone, driver_id))
            cursor.execute("UPDATE vehicles SET driver_id = ? WHERE driver_id = ?", (new_id_int, driver_id))
            try:
                cursor.execute("UPDATE planned_trips SET driver_id = ? WHERE driver_id = ?", (new_id_int, driver_id))
            except:
                pass
            final_id = new_id_int
        else:
            cursor.execute("UPDATE drivers SET name = ?, phone = ? WHERE id = ?",
                           (name, phone, driver_id))
            final_id = driver_id
        conn.commit()
        conn.close()
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          'edit_driver', 'driver', final_id, f"Обновлён водитель: {name}")
        return jsonify({'success': True, 'id': final_id})
    except Exception as e:
        print(f"❌ Ошибка в update_driver: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/drivers/<int:driver_id>', methods=['DELETE'])
@admin_required
def delete_driver(driver_id):
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        row = cursor.execute("SELECT name FROM drivers WHERE id = ?", (driver_id,)).fetchone()
        dname = row['name'] if row else f'#{driver_id}'
        cursor.execute("UPDATE vehicles SET driver_id = NULL WHERE driver_id = ?", (driver_id,))
        cursor.execute("DELETE FROM drivers WHERE id = ?", (driver_id,))
        conn.commit()
        conn.close()
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          'delete_driver', 'driver', driver_id, f"Удалён водитель: {dname}")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в delete_driver: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/vehicles', methods=['POST'])
@login_required
def create_vehicle():
    try:
        data = request.json
        name = data.get('name','').strip()
        number = data.get('number','').strip()
        driver_id = data.get('driver_id') or None
        status = data.get('status','в_гараже')
        notes = data.get('notes','')
        custom_id = data.get('id')
        if not name:
            return jsonify({'error': 'Название обязательно'}), 400
        if driver_id is not None and driver_id != '':
            try:
                driver_id = int(driver_id)
            except:
                driver_id = None
        else:
            driver_id = None
        conn = get_transport_db()
        cursor = conn.cursor()
        now = datetime.now().strftime('%d.%m.%Y %H:%M')
        if custom_id is not None and str(custom_id).strip() != '':
            try:
                custom_id = int(custom_id)
            except:
                conn.close()
                return jsonify({'error': 'ID должен быть целым числом'}), 400
            if cursor.execute("SELECT id FROM vehicles WHERE id = ?", (custom_id,)).fetchone():
                conn.close()
                return jsonify({'error': f'ID {custom_id} уже занят'}), 400
            cursor.execute('''
                INSERT INTO vehicles (id, name, number, driver_id, status, notes, updated_at)
                VALUES (?,?,?,?,?,?,?)
            ''', (custom_id, name, number, driver_id, status, notes, now))
            new_id = custom_id
        else:
            cursor.execute('''
                INSERT INTO vehicles (name, number, driver_id, status, notes, updated_at)
                VALUES (?,?,?,?,?,?)
            ''', (name, number, driver_id, status, notes, now))
            new_id = cursor.lastrowid
        add_history_record(conn, cursor, new_id, name, '', status, notes, None)
        conn.commit()
        conn.close()
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          'create_vehicle', 'vehicle', new_id, f"Создан транспорт: {name}")
        return jsonify({'success': True, 'id': new_id})
    except Exception as e:
        print(f"❌ Ошибка в create_vehicle: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/vehicles/<int:vehicle_id>/update', methods=['POST'])
@login_required
def update_vehicle(vehicle_id):
    try:
        data = request.json
        name = data.get('name','').strip()
        driver_id = data.get('driver_id')
        status = data.get('status','в_гараже')
        notes = data.get('notes','')
        new_id = data.get('id')
        if not name:
            return jsonify({'error': 'Название обязательно'}), 400
        if driver_id is not None and driver_id != '':
            try:
                driver_id = int(driver_id)
            except:
                driver_id = None
        else:
            driver_id = None
        conn = get_transport_db()
        cursor = conn.cursor()
        old = cursor.execute("SELECT status FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
        if not old:
            conn.close()
            return jsonify({'error': 'Транспорт не найден'}), 404
        old_status = old['status']
        if status == 'в_гараже':
            driver_id = None
            notes = ''
        elif status == 'ожидание':
            notes = ''
        now = datetime.now().strftime('%d.%m.%Y %H:%M')

        try:
            new_id_int = int(new_id) if new_id is not None and str(new_id).strip() != '' else None
        except:
            conn.close()
            return jsonify({'error': 'ID должен быть целым числом'}), 400

        final_id = vehicle_id
        if new_id_int is not None and new_id_int != vehicle_id:
            if cursor.execute("SELECT id FROM vehicles WHERE id = ?", (new_id_int,)).fetchone():
                conn.close()
                return jsonify({'error': f'ID {new_id_int} уже занят'}), 400
            cursor.execute('''
                UPDATE vehicles SET id=?, name=?, driver_id=?, status=?, notes=?, updated_at=?
                WHERE id=?
            ''', (new_id_int, name, driver_id, status, notes, now, vehicle_id))
            cursor.execute("UPDATE transport_history SET vehicle_id = ? WHERE vehicle_id = ?", (new_id_int, vehicle_id))
            try:
                cursor.execute("UPDATE planned_trips SET vehicle_id = ? WHERE vehicle_id = ?", (new_id_int, vehicle_id))
            except:
                pass
            final_id = new_id_int
        else:
            cursor.execute('''
                UPDATE vehicles SET name=?, driver_id=?, status=?, notes=?, updated_at=?
                WHERE id=?
            ''', (name, driver_id, status, notes, now, vehicle_id))
        conn.commit()

        driver_name = ''
        if driver_id:
            dr = cursor.execute("SELECT name FROM drivers WHERE id = ?", (driver_id,)).fetchone()
            if dr:
                driver_name = dr['name']
        add_history_record(conn, cursor, final_id, name, driver_name, status, notes, old_status if old_status != status else None)
        conn.commit()
        conn.close()

        details = f"Обновлён транспорт '{name}' (статус: {status}"
        if driver_name:
            details += f", водитель: {driver_name}"
        details += ")"
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          'edit_vehicle', 'vehicle', final_id, details)
        return jsonify({'success': True, 'id': final_id})
    except Exception as e:
        print(f"❌ Ошибка в update_vehicle: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/vehicles/<int:vehicle_id>', methods=['DELETE'])
@login_required
def delete_vehicle(vehicle_id):
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        row = cursor.execute("SELECT name FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
        vname = row['name'] if row else f'#{vehicle_id}'
        cursor.execute("DELETE FROM vehicles WHERE id = ?", (vehicle_id,))
        conn.commit()
        conn.close()
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          'delete_vehicle', 'vehicle', vehicle_id, f"Удалён транспорт: {vname}")
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/transport-history/export-excel')
@login_required
def export_transport_history():
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM transport_history ORDER BY timestamp DESC")
        rows = cursor.fetchall()
        conn.close()
        if not rows:
            return jsonify({'error': 'Нет данных'}), 400
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Статистика"
        headers = ['Дата', 'Время', 'Транспорт', 'Водитель', 'Статус', 'Примечание', 'Длительность']
        for col, h in enumerate(headers, 1):
            ws.cell(row=1, column=col, value=h)
        labels = {'в_работе':'В работе','ожидание':'Ожидание','ремонт':'Ремонт','в_гараже':'В гараже'}
        for i, row in enumerate(rows, 2):
            d = dict(row)
            ws.cell(row=i, column=1, value=d.get('date', ''))
            ws.cell(row=i, column=2, value=d.get('time', ''))
            ws.cell(row=i, column=3, value=d.get('vehicle_name', ''))
            ws.cell(row=i, column=4, value=d.get('driver', ''))
            ws.cell(row=i, column=5, value=labels.get(d.get('status',''), d.get('status','')))
            ws.cell(row=i, column=6, value=d.get('notes', ''))
            ws.cell(row=i, column=7, value=d.get('duration', ''))
        style_excel_worksheet(ws, headers, len(rows), col_widths=[13, 10, 22, 22, 14, 40, 15])
        out = BytesIO()
        wb.save(out)
        out.seek(0)
        return send_file(out, as_attachment=True,
                         download_name=f'transport_stats_{datetime.now().strftime("%Y%m%d_%H%M")}.xlsx',
                         mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/archive-trips/export-excel')
@login_required
def export_archive():
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM archive_trips ORDER BY created_at DESC")
        rows = cursor.fetchall()
        conn.close()
        if not rows:
            return jsonify({'error': 'Нет данных'}), 400
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Архив"
        headers = ['ID', 'Дата', 'Время', 'Транспорт', 'Водитель', 'Комментарий', 'Статус']
        for col, h in enumerate(headers, 1):
            ws.cell(row=1, column=col, value=h)
        for i, row in enumerate(rows, 2):
            d = dict(row)
            ws.cell(row=i, column=1, value=d.get('id', ''))
            ws.cell(row=i, column=2, value=d.get('date', ''))
            ws.cell(row=i, column=3, value=d.get('time', ''))
            ws.cell(row=i, column=4, value=d.get('vehicle', ''))
            ws.cell(row=i, column=5, value=d.get('driver', ''))
            ws.cell(row=i, column=6, value=d.get('comment', ''))
            ws.cell(row=i, column=7, value=d.get('status', ''))
        style_excel_worksheet(ws, headers, len(rows), col_widths=[6, 13, 10, 24, 22, 40, 14])
        out = BytesIO()
        wb.save(out)
        out.seek(0)
        return send_file(out, as_attachment=True,
                         download_name=f'archive_{datetime.now().strftime("%Y%m%d_%H%M")}.xlsx',
                         mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: ЗАПЛАНИРОВАННЫЕ ПОЕЗДКИ (динамическая адаптация)
# ======================================================

def ensure_planned_trips_table(cursor):
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='planned_trips'")
    if not cursor.fetchone():
        print("🔄 Создание таблицы planned_trips в динамическом режиме...")
        cursor.execute('''
            CREATE TABLE planned_trips (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT, time TEXT,
                vehicle_id INTEGER, driver_id INTEGER,
                comment TEXT, done INTEGER DEFAULT 0, created_at TEXT
            )
        ''')
        return True
    return False

def get_planned_trips_table_info(cursor):
    cursor.execute("PRAGMA table_info(planned_trips)")
    cols = cursor.fetchall()
    col_names = [col[1] for col in cols]
    return {
        'has_done': 'done' in col_names,
        'has_created_at': 'created_at' in col_names,
        'has_driver_id': 'driver_id' in col_names,
        'has_vehicle_id': 'vehicle_id' in col_names,
        'has_comment': 'comment' in col_names,
        'all_cols': col_names
    }

@app.route('/api/planned-trips')
@login_required
def get_planned_trips():
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        ensure_planned_trips_table(cursor)
        info = get_planned_trips_table_info(cursor)
        query = 'SELECT pt.* FROM planned_trips pt'
        if info['has_vehicle_id'] and info['has_driver_id']:
            query = '''
                SELECT pt.*, v.name as vehicle_name, d.name as driver_name
                FROM planned_trips pt
                LEFT JOIN vehicles v ON pt.vehicle_id = v.id
                LEFT JOIN drivers d ON pt.driver_id = d.id
            '''
        if info['has_done']:
            query += ' WHERE pt.done = 0'
        query += ' ORDER BY pt.date, pt.time'
        cursor.execute(query)
        rows = cursor.fetchall()
        conn.close()
        result = []
        for row in rows:
            d = dict(row)
            if 'vehicle_name' in d:
                d['vehicle'] = d['vehicle_name']
                del d['vehicle_name']
            if 'driver_name' in d:
                d['driver'] = d['driver_name']
                del d['driver_name']
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ Ошибка в get_planned_trips: {e}")
        traceback.print_exc()
        return jsonify([])

@app.route('/api/planned-trips', methods=['POST'])
@login_required
def create_planned_trip():
    try:
        data = request.json
        date = data.get('date')
        time = data.get('time')
        vehicle_id = data.get('vehicle_id')
        driver_id = data.get('driver_id')
        comment = data.get('comment', '')
        if not date or not time or not vehicle_id:
            return jsonify({'error': 'Дата, время и транспорт обязательны'}), 400
        conn = get_transport_db()
        cursor = conn.cursor()
        ensure_planned_trips_table(cursor)
        info = get_planned_trips_table_info(cursor)
        cols = ['date', 'time']
        placeholders = ['?', '?']
        values = [date, time]
        if info['has_vehicle_id']:
            cols.append('vehicle_id'); placeholders.append('?'); values.append(vehicle_id)
        if info['has_driver_id'] and driver_id:
            cols.append('driver_id'); placeholders.append('?'); values.append(driver_id)
        if info['has_comment']:
            cols.append('comment'); placeholders.append('?'); values.append(comment)
        if info['has_done']:
            cols.append('done'); placeholders.append('?'); values.append(0)
        if info['has_created_at']:
            cols.append('created_at'); placeholders.append('?'); values.append(datetime.now().isoformat())
        query = f"INSERT INTO planned_trips ({','.join(cols)}) VALUES ({','.join(placeholders)})"
        cursor.execute(query, values)
        conn.commit()
        new_id = cursor.lastrowid
        conn.close()
        return jsonify({'success': True, 'id': new_id})
    except Exception as e:
        print(f"❌ Ошибка в create_planned_trip: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/planned-trips/<int:trip_id>/update', methods=['POST'])
@login_required
def update_planned_trip(trip_id):
    try:
        data = request.json
        date = data.get('date')
        time = data.get('time')
        vehicle_id = data.get('vehicle_id')
        driver_id = data.get('driver_id')
        comment = data.get('comment', '')
        conn = get_transport_db()
        cursor = conn.cursor()
        ensure_planned_trips_table(cursor)
        info = get_planned_trips_table_info(cursor)
        set_parts = []
        values = []
        set_parts.append("date = ?"); values.append(date)
        set_parts.append("time = ?"); values.append(time)
        if info['has_vehicle_id']:
            set_parts.append("vehicle_id = ?"); values.append(vehicle_id)
        if info['has_driver_id']:
            set_parts.append("driver_id = ?"); values.append(driver_id)
        if info['has_comment']:
            set_parts.append("comment = ?"); values.append(comment)
        if info['has_done']:
            set_parts.append("done = 0")
        values.append(trip_id)
        query = f"UPDATE planned_trips SET {', '.join(set_parts)} WHERE id = ?"
        cursor.execute(query, values)
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в update_planned_trip: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/planned-trips/<int:trip_id>/start', methods=['POST'])
@login_required
def start_planned_trip(trip_id):
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        ensure_planned_trips_table(cursor)
        info = get_planned_trips_table_info(cursor)
        cursor.execute("SELECT * FROM planned_trips WHERE id = ?", (trip_id,))
        trip = cursor.fetchone()
        if not trip:
            conn.close()
            return jsonify({'error': 'Поездка не найдена'}), 404

        trip_dict = dict(trip)
        vehicle_id = trip_dict.get('vehicle_id')
        driver_id = trip_dict.get('driver_id') if info['has_driver_id'] else None
        trip_comment = trip_dict.get('comment') or ''

        if info['has_done']:
            cursor.execute("UPDATE planned_trips SET done = 1 WHERE id = ?", (trip_id,))
        else:
            cursor.execute("DELETE FROM planned_trips WHERE id = ?", (trip_id,))

        vehicle_name = ''
        driver_name = ''
        if vehicle_id:
            v = cursor.execute("SELECT name, notes, status FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
            if v:
                vehicle_name = v['name']
        if driver_id:
            d = cursor.execute("SELECT name FROM drivers WHERE id = ?", (driver_id,)).fetchone()
            if d:
                driver_name = d['name']

        now_iso = datetime.now().isoformat()
        cursor.execute('''
            INSERT INTO archive_trips (trip_id, date, time, vehicle, driver, comment, status, created_at)
            VALUES (?,?,?,?,?,?,?,?)
        ''', (trip_id, trip_dict.get('date'), trip_dict.get('time'), vehicle_name, driver_name, trip_comment, 'Выполнена', now_iso))

        if vehicle_id:
            old = cursor.execute("SELECT status, notes FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
            old_status = old['status'] if old else 'в_гараже'
            old_notes = old['notes'] if old else ''
            new_notes = trip_comment
            if old_notes and new_notes:
                new_notes = old_notes + ' | ' + new_notes
            elif not old_notes and new_notes:
                new_notes = new_notes
            else:
                new_notes = old_notes
            cursor.execute('''
                UPDATE vehicles SET status='в_работе', driver_id=?, notes=?, updated_at=?
                WHERE id=?
            ''', (driver_id, new_notes, datetime.now().strftime('%d.%m.%Y %H:%M'), vehicle_id))
            add_history_record(conn, cursor, vehicle_id, vehicle_name, driver_name, 'в_работе', new_notes, old_status)

        conn.commit()
        conn.close()
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          'start_trip', 'vehicle', vehicle_id,
                          f"Запущена поездка #{trip_id} ({vehicle_name}" + (f", {driver_name}" if driver_name else "") + ")")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в start_planned_trip: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/planned-trips/<int:trip_id>', methods=['DELETE'])
@login_required
def delete_planned_trip(trip_id):
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        ensure_planned_trips_table(cursor)
        info = get_planned_trips_table_info(cursor)
        cursor.execute("SELECT * FROM planned_trips WHERE id = ?", (trip_id,))
        trip = cursor.fetchone()
        if trip:
            vehicle_name = ''
            driver_name = ''
            if info['has_vehicle_id'] and trip['vehicle_id']:
                v = cursor.execute("SELECT name FROM vehicles WHERE id = ?", (trip['vehicle_id'],)).fetchone()
                if v: vehicle_name = v['name']
            if info['has_driver_id'] and trip['driver_id']:
                d = cursor.execute("SELECT name FROM drivers WHERE id = ?", (trip['driver_id'],)).fetchone()
                if d: driver_name = d['name']
            now_iso = datetime.now().isoformat()
            cursor.execute('''
                INSERT INTO archive_trips (trip_id, date, time, vehicle, driver, comment, status, created_at)
                VALUES (?,?,?,?,?,?,?,?)
            ''', (trip_id, trip['date'], trip['time'], vehicle_name, driver_name, trip['comment'] or '', 'Отменена', now_iso))
        cursor.execute("DELETE FROM planned_trips WHERE id = ?", (trip_id,))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в delete_planned_trip: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: АРХИВ, СТАТИСТИКА ТРАНСПОРТА
# ======================================================

@app.route('/api/archive-trips')
@login_required
def get_archive_trips():
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM archive_trips ORDER BY created_at DESC")
        rows = cursor.fetchall()
        conn.close()
        return jsonify([dict(row) for row in rows])
    except Exception as e:
        return jsonify([])

@app.route('/api/archive-trips/<int:archive_id>', methods=['DELETE'])
@login_required
def delete_archive_trip(archive_id):
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM archive_trips WHERE id = ?", (archive_id,))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/transport-history')
@login_required
def get_transport_history():
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM transport_history ORDER BY timestamp DESC LIMIT 2000")
        rows = cursor.fetchall()
        conn.close()
        return jsonify([dict(row) for row in rows])
    except Exception as e:
        return jsonify([])

@app.route('/api/transport-history/<int:history_id>', methods=['DELETE'])
@admin_required
def delete_transport_history(history_id):
    try:
        conn = get_transport_db()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM transport_history WHERE id = ?", (history_id,))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: ОТЧЁТЫ (ПОЛНАЯ ВЕРСИЯ)
# ======================================================

@app.route('/api/reports/stats')
@login_required
@module_required('module_reports_enabled')
def get_report_stats():
    """Полная статистика для отчётов: timeline, распределения, среднее время."""
    try:
        start_date = request.args.get('startDate')
        end_date = request.args.get('endDate')
        group = request.args.get('group', 'day')
        object_filter = request.args.get('object', 'all')
        status_filter = request.args.get('status', 'all')
        assignee_filter = request.args.get('assignee', 'all')

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        has_deleted = 'deleted_at' in cols

        if start_date and end_date:
            try:
                start_dt = datetime.strptime(start_date, '%Y-%m-%d')
                end_dt = datetime.strptime(end_date, '%Y-%m-%d')
                start_str = start_dt.strftime('%d.%m.%Y')
                end_str = end_dt.strftime('%d.%m.%Y')
            except:
                start_str = start_date
                end_str = end_date
        else:
            start_str = None
            end_str = None

        conditions = []
        params = []
        if has_deleted:
            conditions.append("deleted_at IS NULL")
        if start_str and end_str:
            conditions.append("start_date >= ? AND start_date <= ?")
            params.extend([start_str, end_str])
        if object_filter != 'all':
            conditions.append("object = ?")
            params.append(object_filter)
        if status_filter == 'active':
            conditions.append("(end_date IS NULL OR end_date='' OR end_time IS NULL OR end_time='')")
        elif status_filter == 'closed':
            conditions.append("(end_date IS NOT NULL AND end_date!='' AND end_time IS NOT NULL AND end_time!='')")
        if assignee_filter != 'all':
            if 'created_by' in cols:
                conditions.append("created_by = ?")
                params.append(assignee_filter)

        where_clause = " WHERE " + " AND ".join(conditions) if conditions else ""

        # Timeline
        timeline = []
        if start_str and end_str:
            if group == 'day':
                group_by = "strftime('%d.%m.%Y', start_date || ' ' || start_time)"
                label_fmt = "strftime('%d.%m.%Y', start_date || ' ' || start_time)"
            elif group == 'week':
                group_by = "strftime('%Y-%W', start_date || ' ' || start_time)"
                label_fmt = "strftime('%Y-%W', start_date || ' ' || start_time)"
            elif group == 'month':
                group_by = "strftime('%Y-%m', start_date || ' ' || start_time)"
                label_fmt = "strftime('%Y-%m', start_date || ' ' || start_time)"
            else:
                group_by = "strftime('%d.%m.%Y', start_date || ' ' || start_time)"
                label_fmt = "strftime('%d.%m.%Y', start_date || ' ' || start_time)"
            query = f"""
                SELECT {label_fmt} as label, COUNT(*) as count
                FROM accidents
                {where_clause}
                GROUP BY {group_by}
                ORDER BY start_date, start_time
            """
            cursor.execute(query, params)
            rows = cursor.fetchall()
            timeline = [dict(row) for row in rows]

        # Distribution без учёта status_filter
        cond_no_status = []
        params_no_status = []
        if has_deleted:
            cond_no_status.append("deleted_at IS NULL")
        if start_str and end_str:
            cond_no_status.append("start_date >= ? AND start_date <= ?")
            params_no_status.extend([start_str, end_str])
        if object_filter != 'all':
            cond_no_status.append("object = ?")
            params_no_status.append(object_filter)
        if assignee_filter != 'all' and 'created_by' in cols:
            cond_no_status.append("created_by = ?")
            params_no_status.append(assignee_filter)
        where_no_status = " WHERE " + " AND ".join(cond_no_status) if cond_no_status else ""

        status_query = f"""
            SELECT 
                CASE 
                    WHEN end_date IS NULL OR end_date='' OR end_time IS NULL OR end_time='' THEN 'active' 
                    ELSE 'closed' 
                END as status,
                COUNT(*) as count
            FROM accidents
            {where_no_status}
            GROUP BY status
        """
        cursor.execute(status_query, params_no_status)
        status_dist = {}
        for row in cursor.fetchall():
            status_dist[row['status']] = row['count']

        obj_query = f"""
            SELECT object, COUNT(*) as count
            FROM accidents
            {where_no_status}
            GROUP BY object
        """
        cursor.execute(obj_query, params_no_status)
        object_dist = {}
        for row in cursor.fetchall():
            object_dist[row['object']] = row['count']

        # Транспорт
        conn2 = get_transport_db()
        cur2 = conn2.cursor()
        cur2.execute("PRAGMA table_info(vehicles)")
        vcols = [c[1] for c in cur2.fetchall()]
        if 'status' in vcols:
            cur2.execute("SELECT status, COUNT(*) as count FROM vehicles GROUP BY status")
            transport_status = {row['status']: row['count'] for row in cur2.fetchall()}
        else:
            cur2.execute("SELECT COUNT(*) FROM vehicles")
            transport_status = {'в_гараже': cur2.fetchone()[0]}
        conn2.close()

        # Среднее время устранения
        resolution_trend = []
        avg_resolution = 0
        if start_str and end_str:
            # Trend
            trend_conds = list(cond_no_status)
            trend_params = list(params_no_status)
            trend_conds.append("end_date IS NOT NULL AND end_date != '' AND end_time IS NOT NULL AND end_time != ''")
            trend_where = " WHERE " + " AND ".join(trend_conds)
            query_trend = f"""
                SELECT 
                    strftime('%d.%m.%Y', end_date || ' ' || end_time) as date_label,
                    AVG((julianday(end_date || ' ' || end_time) - julianday(start_date || ' ' || start_time)) * 24) as avg_hours
                FROM accidents
                {trend_where}
                GROUP BY date_label
                ORDER BY date_label
            """
            cursor.execute(query_trend, trend_params)
            resolution_trend = [dict(row) for row in cursor.fetchall()]

            # Avg
            query_avg = f"""
                SELECT AVG((julianday(end_date || ' ' || end_time) - julianday(start_date || ' ' || start_time)) * 24) as avg_hours
                FROM accidents
                {trend_where}
            """
            cursor.execute(query_avg, trend_params)
            avg_row = cursor.fetchone()
            avg_resolution = round(avg_row['avg_hours'], 1) if avg_row and avg_row['avg_hours'] else 0

        conn.close()
        return jsonify({
            'incidentTimeline': timeline,
            'statusDistribution': status_dist,
            'objectDistribution': object_dist,
            'transportStatus': transport_status,
            'resolutionTimeTrend': resolution_trend,
            'avgResolutionTime': avg_resolution
        })
    except Exception as e:
        print(f"❌ Ошибка в /api/reports/stats: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/reports/table')
@login_required
@module_required('module_reports_enabled')
def get_report_table():
    """Табличные данные для отчётов по всем типам."""
    try:
        report_type = request.args.get('type', 'incidents')
        start_date = request.args.get('startDate')
        end_date = request.args.get('endDate')
        object_filter = request.args.get('object', 'all')
        status_filter = request.args.get('status', 'all')
        assignee_filter = request.args.get('assignee', 'all')

        if report_type == 'incidents':
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("PRAGMA table_info(accidents)")
            cols = [c[1] for c in cursor.fetchall()]
            has_deleted = 'deleted_at' in cols
            query = "SELECT id, start_date, start_time, address, object, reason, end_date, end_time FROM accidents"
            conditions = []
            params = []
            if has_deleted:
                conditions.append("deleted_at IS NULL")
            if start_date and end_date:
                try:
                    start_str = datetime.strptime(start_date, '%Y-%m-%d').strftime('%d.%m.%Y')
                    end_str = datetime.strptime(end_date, '%Y-%m-%d').strftime('%d.%m.%Y')
                except:
                    start_str = start_date
                    end_str = end_date
                conditions.append("start_date >= ? AND start_date <= ?")
                params.extend([start_str, end_str])
            if object_filter != 'all':
                conditions.append("object = ?")
                params.append(object_filter)
            if status_filter == 'active':
                conditions.append("(end_date IS NULL OR end_date='' OR end_time IS NULL OR end_time='')")
            elif status_filter == 'closed':
                conditions.append("(end_date IS NOT NULL AND end_date!='' AND end_time IS NOT NULL AND end_time!='')")
            if assignee_filter != 'all' and 'created_by' in cols:
                conditions.append("created_by = ?")
                params.append(assignee_filter)
            if conditions:
                query += " WHERE " + " AND ".join(conditions)
            query += " ORDER BY id DESC"
            cursor.execute(query, params)
            rows = cursor.fetchall()
            result = []
            for row in rows:
                d = dict(row)
                duration = calculate_duration(
                    d.get('start_date', '') + ' ' + d.get('start_time', ''),
                    (d.get('end_date', '') or '') + ' ' + (d.get('end_time', '') or '')
                ) if d.get('end_date') else (None, None)
                d['duration'] = duration[1] if duration and duration[1] else '—'
                d['status'] = 'closed' if (d.get('end_date') and d.get('end_time')) else 'active'
                # Классический подсчёт по датам
                if d.get('end_date') and d.get('start_date'):
                    try:
                        sd = datetime.strptime(d['start_date'] + ' ' + (d.get('start_time') or '00:00'), '%d.%m.%Y %H:%M')
                        ed = datetime.strptime(d['end_date'] + ' ' + (d.get('end_time') or '00:00'), '%d.%m.%Y %H:%M')
                        if ed > sd:
                            mins = int((ed - sd).total_seconds() / 60)
                            d['duration'] = format_duration(mins)
                    except:
                        pass
                result.append(d)
            conn.close()
            return jsonify(result)

        elif report_type == 'transport':
            conn = get_transport_db()
            cursor = conn.cursor()
            cursor.execute("PRAGMA table_info(vehicles)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'status' in cols:
                cursor.execute("""
                    SELECT v.id, v.name, v.status, v.notes,
                           (SELECT COUNT(*) FROM transport_history WHERE vehicle_id = v.id AND status = 'в_работе') as total_trips,
                           (SELECT SUM(duration_minutes) FROM transport_history WHERE vehicle_id = v.id) as total_work_minutes
                    FROM vehicles v
                """)
            else:
                cursor.execute("""
                    SELECT v.id, v.name, '' as status, v.notes,
                           (SELECT COUNT(*) FROM transport_history WHERE vehicle_id = v.id AND status = 'в_работе') as total_trips,
                           (SELECT SUM(duration_minutes) FROM transport_history WHERE vehicle_id = v.id) as total_work_minutes
                    FROM vehicles v
                """)
            rows = cursor.fetchall()
            result = []
            for row in rows:
                d = dict(row)
                d['total_work_time'] = format_duration(d['total_work_minutes']) if d['total_work_minutes'] else '—'
                d['total_trips'] = d['total_trips'] or 0
                cursor2 = conn.cursor()
                cursor2.execute("SELECT name FROM drivers WHERE id = (SELECT driver_id FROM vehicles WHERE id = ?)", (d['id'],))
                dr = cursor2.fetchone()
                d['driver'] = dr['name'] if dr else '—'
                if not d.get('status') or d['status'] == '':
                    d['status'] = 'в_гараже'
                result.append(d)
            conn.close()
            return jsonify(result)

        elif report_type == 'requests':
            conn = get_users_db()
            cursor = conn.cursor()
            query = """
                SELECT r.*, u.display_name as assignee_name
                FROM requests r
                LEFT JOIN users u ON r.assigned_to = u.id
            """
            conditions = []
            params = []
            if start_date and end_date:
                try:
                    start_str = datetime.strptime(start_date, '%Y-%m-%d').isoformat()
                    end_str = datetime.strptime(end_date, '%Y-%m-%d').isoformat()
                except:
                    start_str = start_date
                    end_str = end_date
                conditions.append("r.created_at >= ? AND r.created_at <= ?")
                params.extend([start_str, end_str])
            if status_filter != 'all':
                conditions.append("r.status = ?")
                params.append(status_filter)
            if assignee_filter != 'all':
                conditions.append("r.assigned_to = ?")
                params.append(assignee_filter)
            if conditions:
                query += " WHERE " + " AND ".join(conditions)
            query += " ORDER BY r.id DESC"
            cursor.execute(query, params)
            rows = cursor.fetchall()
            conn.close()
            return jsonify([dict(row) for row in rows])

        elif report_type == 'users':
            conn = get_users_db()
            cursor = conn.cursor()
            cursor.execute("""
                SELECT u.id, u.username, u.display_name, u.role,
                       (SELECT COUNT(*) FROM accidents WHERE created_by = u.id AND end_date IS NOT NULL AND end_date != '') as closed_incidents,
                       (SELECT AVG((julianday(end_date || ' ' || end_time) - julianday(start_date || ' ' || start_time)) * 24) 
                        FROM accidents WHERE created_by = u.id AND end_date IS NOT NULL AND end_date != '') as avg_time_hours,
                       (SELECT COUNT(*) FROM requests WHERE assigned_to = u.id AND status != 'завершена') as active_tasks
                FROM users u
            """)
            rows = cursor.fetchall()
            result = []
            for row in rows:
                d = dict(row)
                d['avg_time'] = round(d['avg_time_hours'], 1) if d['avg_time_hours'] else '—'
                d['closed_incidents'] = d['closed_incidents'] or 0
                d['active_tasks'] = d['active_tasks'] or 0
                result.append(d)
            conn.close()
            return jsonify(result)

        return jsonify([])
    except Exception as e:
        print(f"❌ Ошибка в /api/reports/table: {e}")
        traceback.print_exc()
        return jsonify([])

@app.route('/api/reports/top-reasons')
@login_required
@module_required('module_reports_enabled')
def get_top_reasons():
    """Топ частых причин инцидентов."""
    try:
        start_date = request.args.get('startDate')
        end_date = request.args.get('endDate')
        object_filter = request.args.get('object', 'all')
        limit = request.args.get('limit', 10, type=int)

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(accidents)")
        cols = [c[1] for c in cursor.fetchall()]
        has_deleted = 'deleted_at' in cols

        conditions = []
        params = []
        if has_deleted:
            conditions.append("deleted_at IS NULL")
        if start_date and end_date:
            try:
                start_str = datetime.strptime(start_date, '%Y-%m-%d').strftime('%d.%m.%Y')
                end_str = datetime.strptime(end_date, '%Y-%m-%d').strftime('%d.%m.%Y')
            except:
                start_str = start_date
                end_str = end_date
            conditions.append("start_date >= ? AND start_date <= ?")
            params.extend([start_str, end_str])
        if object_filter != 'all':
            conditions.append("object = ?")
            params.append(object_filter)
        where_clause = " WHERE " + " AND ".join(conditions) if conditions else ""

        query = f"""
            SELECT reason, COUNT(*) as count
            FROM accidents
            {where_clause}
            GROUP BY reason
            ORDER BY count DESC
            LIMIT ?
        """
        params.append(limit)
        cursor.execute(query, params)
        rows = cursor.fetchall()
        conn.close()
        return jsonify([dict(row) for row in rows])
    except Exception as e:
        print(f"❌ Ошибка в /api/reports/top-reasons: {e}")
        traceback.print_exc()
        return jsonify([])

@app.route('/api/reports/export')
@login_required
@module_required('module_reports_enabled')
def export_report_excel():
    """Универсальный экспорт: инциденты/транспорт/заявки/сотрудники."""
    try:
        report_type = request.args.get('type', 'incidents')
        start_date = request.args.get('startDate')
        end_date = request.args.get('endDate')
        object_filter = request.args.get('object', 'all')
        status_filter = request.args.get('status', 'all')
        assignee_filter = request.args.get('assignee', 'all')

        if report_type == 'incidents':
            # Используем готовую функцию
            return export_incidents_excel()

        elif report_type == 'transport':
            conn = get_transport_db()
            cursor = conn.cursor()
            cursor.execute("PRAGMA table_info(vehicles)")
            cols = [c[1] for c in cursor.fetchall()]
            if 'status' in cols:
                cursor.execute("""SELECT v.id, v.name, v.status, v.notes,
                                  (SELECT COUNT(*) FROM transport_history WHERE vehicle_id = v.id AND status='в_работе') as trips,
                                  (SELECT SUM(duration_minutes) FROM transport_history WHERE vehicle_id = v.id) as mins
                                  FROM vehicles v""")
            else:
                cursor.execute("""SELECT v.id, v.name, '' as status, v.notes,
                                  (SELECT COUNT(*) FROM transport_history WHERE vehicle_id = v.id AND status='в_работе') as trips,
                                  (SELECT SUM(duration_minutes) FROM transport_history WHERE vehicle_id = v.id) as mins
                                  FROM vehicles v""")
            rows = cursor.fetchall()
            conn.close()
            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = "Транспорт"
            headers = ['ID', 'Название', 'Статус', 'Водитель', 'Время в работе', 'Выездов', 'Примечание']
            for col, h in enumerate(headers, 1):
                ws.cell(row=1, column=col, value=h)
            status_labels = {'в_работе':'В работе','ожидание':'Ожидание','ремонт':'Ремонт','в_гараже':'В гараже'}
            for i, row in enumerate(rows, 2):
                d = dict(row)
                conn2 = get_transport_db()
                c2 = conn2.cursor()
                c2.execute("SELECT name FROM drivers WHERE id = (SELECT driver_id FROM vehicles WHERE id = ?)", (d['id'],))
                dr = c2.fetchone()
                d['driver'] = dr['name'] if dr else '—'
                conn2.close()
                ws.cell(row=i, column=1, value=d['id'])
                ws.cell(row=i, column=2, value=d.get('name', ''))
                ws.cell(row=i, column=3, value=status_labels.get(d.get('status',''), d.get('status','')))
                ws.cell(row=i, column=4, value=d.get('driver', ''))
                ws.cell(row=i, column=5, value=format_duration(d['mins']) if d['mins'] else '—')
                ws.cell(row=i, column=6, value=d.get('trips', 0) or 0)
                ws.cell(row=i, column=7, value=d.get('notes', ''))
            style_excel_worksheet(ws, headers, len(rows), col_widths=[6, 24, 14, 22, 16, 10, 30])
            out = BytesIO()
            wb.save(out)
            out.seek(0)
            return send_file(out, as_attachment=True,
                             download_name=f'transport_report_{datetime.now().strftime("%Y%m%d_%H%M")}.xlsx',
                             mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

        elif report_type == 'requests':
            conn = get_users_db()
            cursor = conn.cursor()
            cursor.execute("""SELECT r.*, u.display_name as assignee_name
                              FROM requests r
                              LEFT JOIN users u ON r.assigned_to = u.id
                              ORDER BY r.id DESC""")
            rows = cursor.fetchall()
            conn.close()
            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = "Заявки"
            headers = ['ID', 'Название', 'Статус', 'Приоритет', 'Создана', 'Исполнитель', 'Описание']
            for col, h in enumerate(headers, 1):
                ws.cell(row=1, column=col, value=h)
            status_labels = {'новая':'Новая','актуальная':'Актуальная','завершена':'Завершённая'}
            for i, row in enumerate(rows, 2):
                d = dict(row)
                ws.cell(row=i, column=1, value=d.get('id', ''))
                ws.cell(row=i, column=2, value=d.get('title', ''))
                ws.cell(row=i, column=3, value=status_labels.get(d.get('status',''), d.get('status','')))
                ws.cell(row=i, column=4, value=d.get('priority', ''))
                ws.cell(row=i, column=5, value=d.get('created_at', ''))
                ws.cell(row=i, column=6, value=d.get('assignee_name', '') or '—')
                ws.cell(row=i, column=7, value=d.get('description', ''))
            style_excel_worksheet(ws, headers, len(rows), col_widths=[6, 30, 14, 12, 20, 22, 40])
            out = BytesIO()
            wb.save(out)
            out.seek(0)
            return send_file(out, as_attachment=True,
                             download_name=f'requests_report_{datetime.now().strftime("%Y%m%d_%H%M")}.xlsx',
                             mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

        elif report_type == 'users':
            conn = get_users_db()
            cursor = conn.cursor()
            cursor.execute("""SELECT u.id, u.username, u.display_name, u.role,
                              (SELECT COUNT(*) FROM accidents WHERE created_by = u.id AND end_date IS NOT NULL AND end_date != '') as closed_incidents,
                              (SELECT AVG((julianday(end_date || ' ' || end_time) - julianday(start_date || ' ' || start_time)) * 24) 
                               FROM accidents WHERE created_by = u.id AND end_date IS NOT NULL AND end_date != '') as avg_hours,
                              (SELECT COUNT(*) FROM requests WHERE assigned_to = u.id AND status != 'завершена') as active_tasks
                              FROM users u""")
            rows = cursor.fetchall()
            conn.close()
            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = "Сотрудники"
            headers = ['Ф.И.О.', 'Логин', 'Роль', 'Закрыто инцидентов', 'Среднее время (ч)', 'Активных задач']
            for col, h in enumerate(headers, 1):
                ws.cell(row=1, column=col, value=h)
            for i, row in enumerate(rows, 2):
                d = dict(row)
                ws.cell(row=i, column=1, value=d.get('display_name') or d.get('username', ''))
                ws.cell(row=i, column=2, value=d.get('username', ''))
                ws.cell(row=i, column=3, value=d.get('role', ''))
                ws.cell(row=i, column=4, value=d.get('closed_incidents', 0) or 0)
                ws.cell(row=i, column=5, value=round(d['avg_hours'], 1) if d.get('avg_hours') else '—')
                ws.cell(row=i, column=6, value=d.get('active_tasks', 0) or 0)
            style_excel_worksheet(ws, headers, len(rows), col_widths=[26, 20, 20, 16, 16, 14])
            out = BytesIO()
            wb.save(out)
            out.seek(0)
            return send_file(out, as_attachment=True,
                             download_name=f'users_report_{datetime.now().strftime("%Y%m%d_%H%M")}.xlsx',
                             mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

        return jsonify({'error': 'Неизвестный тип отчёта'}), 400
    except Exception as e:
        print(f"❌ Ошибка export_report: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/reports/send-email', methods=['POST'])
@login_required
@module_required('module_reports_enabled')
def send_report_email():
    return jsonify({'success': False, 'error': 'Функция отправки по email в разработке'}), 501

@app.route('/api/reports/send-telegram', methods=['POST'])
@login_required
@module_required('module_reports_enabled')
def send_report_telegram():
    return jsonify({'success': False, 'error': 'Функция отправки в Telegram в разработке'}), 501

# ===== ШАБЛОНЫ ОТЧЁТОВ =====
@app.route('/api/reports/templates', methods=['GET'])
@login_required
@module_required('module_reports_enabled')
def get_report_templates():
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, name, filters FROM report_templates WHERE user_id = ? ORDER BY name", (session['user_id'],))
        rows = cursor.fetchall()
        conn.close()
        return jsonify([dict(row) for row in rows])
    except sqlite3.OperationalError:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS report_templates (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                name TEXT,
                filters TEXT,
                created_at TEXT,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
        ''')
        conn.commit()
        conn.close()
        return jsonify([])

@app.route('/api/reports/templates', methods=['POST'])
@login_required
@module_required('module_reports_enabled')
def save_report_template():
    try:
        data = request.json
        name = data.get('name', '').strip()
        filters = data.get('filters', {})
        if not name:
            return jsonify({'error': 'Название шаблона обязательно'}), 400
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='report_templates'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE TABLE report_templates (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    name TEXT,
                    filters TEXT,
                    created_at TEXT,
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
            ''')
            conn.commit()
        now = datetime.now().isoformat()
        cursor.execute(
            "INSERT INTO report_templates (user_id, name, filters, created_at) VALUES (?, ?, ?, ?)",
            (session['user_id'], name, json.dumps(filters), now)
        )
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/reports/templates/<int:template_id>', methods=['GET'])
@login_required
@module_required('module_reports_enabled')
def get_report_template(template_id):
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM report_templates WHERE id = ? AND user_id = ?", (template_id, session['user_id']))
    row = cursor.fetchone()
    conn.close()
    if not row:
        return jsonify({'error': 'Шаблон не найден'}), 404
    d = dict(row)
    d['filters'] = json.loads(d['filters'])
    return jsonify(d)

@app.route('/api/reports/templates/<int:template_id>', methods=['DELETE'])
@login_required
@module_required('module_reports_enabled')
def delete_report_template(template_id):
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM report_templates WHERE id = ? AND user_id = ?", (template_id, session['user_id']))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

# ======================================================
#  API: СВОДКИ (summaries) — защищены модулем module_summaries_enabled
# ======================================================

@app.route('/api/summaries', methods=['GET'])
@login_required
@module_required('module_summaries_enabled')
def get_summaries():
    """Список всех сводок, отсортирован по дате создания (сначала новые)."""
    try:
        user_id = session['user_id']
        user_role = session.get('role', 'Наблюдатель')
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("""
            SELECT s.id, s.title, s.description, s.filename, s.file_size,
                   s.uploaded_by, s.created_at,
                   COALESCE(u.display_name, u.username, 'Неизвестный') as uploader_name
            FROM summaries s
            LEFT JOIN users u ON s.uploaded_by = u.id
            ORDER BY s.created_at DESC
        """)
        rows = cursor.fetchall()
        conn.close()
        result = []
        for row in rows:
            d = dict(row)
            d['can_delete'] = (d.get('uploaded_by') == user_id) or (user_role == 'Администратор')
            result.append(d)
        return jsonify(result)
    except Exception as e:
        print(f"❌ Ошибка в get_summaries: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/summaries', methods=['POST'])
@login_required
@module_required('module_summaries_enabled')
def upload_summary():
    """Загрузка новой сводки (только Диспетчер/Администратор)."""
    try:
        user_role = session.get('role', 'Наблюдатель')
        if user_role not in ('Администратор', 'Диспетчер'):
            return jsonify({'error': 'Только диспетчеры и администраторы могут загружать сводки'}), 403

        if 'file' not in request.files:
            return jsonify({'error': 'Файл не выбран'}), 400
        file = request.files['file']
        if not file or not file.filename:
            return jsonify({'error': 'Файл не выбран'}), 400

        fname = file.filename
        ext = os.path.splitext(fname)[1].lower()
        if ext not in ('.xlsx', '.xls'):
            return jsonify({'error': 'Поддерживаются только Excel-файлы (.xlsx, .xls)'}), 400

        data = file.read()
        size = len(data)
        if size == 0:
            return jsonify({'error': 'Файл пуст'}), 400

        title = (request.form.get('title') or '').strip() or fname
        description = (request.form.get('description') or '').strip()
        user_id = session['user_id']
        now = datetime.now().isoformat()

        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO summaries (title, description, filename, file_data, file_size, uploaded_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (title, description, fname, data, size, user_id, now))
        conn.commit()
        new_id = cursor.lastrowid
        conn.close()

        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'upload_summary', 'summary', new_id, f"Загружена сводка: {title}")
        return jsonify({'success': True, 'id': new_id})
    except Exception as e:
        print(f"❌ Ошибка в upload_summary: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/summaries/<int:summary_id>/download', methods=['GET'])
@login_required
@module_required('module_summaries_enabled')
def download_summary(summary_id):
    """Скачивание Excel-файла сводки."""
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT filename, file_data FROM summaries WHERE id = ?", (summary_id,))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return jsonify({'error': 'Сводка не найдена'}), 404
        if not row['file_data']:
            return jsonify({'error': 'Файл повреждён'}), 500

        filename = row['filename'] or 'summary.xlsx'
        ext = os.path.splitext(filename)[1].lower()
        if ext == '.xls':
            mimetype = 'application/vnd.ms-excel'
        else:
            mimetype = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

        return send_file(
            BytesIO(row['file_data']),
            as_attachment=True,
            download_name=filename,
            mimetype=mimetype
        )
    except Exception as e:
        print(f"❌ Ошибка в download_summary: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/summaries/<int:summary_id>/preview', methods=['GET'])
@login_required
@module_required('module_summaries_enabled')
def preview_summary(summary_id):
    """Предпросмотр содержимого Excel-файла в виде JSON (для рендера на странице)."""
    try:
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT filename, file_data FROM summaries WHERE id = ?", (summary_id,))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return jsonify({'error': 'Сводка не найдена'}), 404
        if not row['file_data']:
            return jsonify({'error': 'Файл повреждён'}), 500

        file_data = row['file_data']
        filename = row['filename'] or 'file.xlsx'

        MAX_SHEETS = 10
        MAX_ROWS = 500
        MAX_COLS = 50

        try:
            wb = openpyxl.load_workbook(BytesIO(file_data), data_only=True, read_only=True)
        except Exception as parse_err:
            print(f"⚠️ Не удалось прочитать Excel #{summary_id}: {parse_err}")
            return jsonify({
                'error': 'Не удалось прочитать файл для предпросмотра. '
                         'Возможно, это старый формат .xls. Скачайте файл, чтобы открыть его в Excel.',
                'sheets': []
            })

        sheets = []
        for sheet_name in wb.sheetnames[:MAX_SHEETS]:
            ws = wb[sheet_name]
            rows_data = []
            truncated = False
            total_rows = ws.max_row or 0
            try:
                for r_idx, row in enumerate(ws.iter_rows(values_only=True)):
                    if len(rows_data) >= MAX_ROWS:
                        truncated = True
                        break
                    cleaned = []
                    for v in list(row)[:MAX_COLS]:
                        if v is None:
                            cleaned.append('')
                        elif isinstance(v, (int, float, bool, str)):
                            cleaned.append(v)
                        elif hasattr(v, 'strftime'):
                            try:
                                if hasattr(v, 'hour'):
                                    cleaned.append(v.strftime('%d.%m.%Y %H:%M'))
                                else:
                                    cleaned.append(v.strftime('%d.%m.%Y'))
                            except Exception:
                                cleaned.append(str(v))
                        else:
                            cleaned.append(str(v))
                    rows_data.append(cleaned)
            except Exception as row_err:
                print(f"⚠️ Ошибка чтения строк листа '{sheet_name}': {row_err}")
                truncated = True

            sheets.append({
                'name': sheet_name,
                'rows': rows_data,
                'truncated': truncated,
                'total_rows': total_rows
            })

        try:
            wb.close()
        except Exception:
            pass

        return jsonify({
            'filename': filename,
            'sheets': sheets
        })
    except Exception as e:
        print(f"❌ Ошибка в preview_summary: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/summaries/<int:summary_id>', methods=['DELETE'])
@login_required
@module_required('module_summaries_enabled')
def delete_summary(summary_id):
    """Удаление сводки (автор или администратор)."""
    try:
        user_role = session.get('role', 'Наблюдатель')
        user_id = session['user_id']
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT title, uploaded_by FROM summaries WHERE id = ?", (summary_id,))
        row = cursor.fetchone()
        if not row:
            conn.close()
            return jsonify({'error': 'Сводка не найдена'}), 404
        if row['uploaded_by'] != user_id and user_role != 'Администратор':
            conn.close()
            return jsonify({'error': 'Доступ запрещён'}), 403
        title = row['title'] or f'#{summary_id}'
        cursor.execute("DELETE FROM summaries WHERE id = ?", (summary_id,))
        conn.commit()
        conn.close()
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'delete_summary', 'summary', summary_id, f"Удалена сводка: {title}")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в delete_summary: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: НАСТРОЙКИ (для фона авторизации и модулей)
# ======================================================

def ensure_settings_table():
    conn = get_users_db()
    cursor = conn.cursor()
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'")
    if not cursor.fetchone():
        cursor.execute('''
            CREATE TABLE settings (
                key TEXT PRIMARY KEY,
                value TEXT
            )
        ''')
        conn.commit()
    conn.close()

@app.route('/api/settings', methods=['GET'])
@login_required
def get_settings():
    try:
        ensure_settings_table()
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT key, value FROM settings")
        rows = cursor.fetchall()
        conn.close()
        return jsonify([dict(row) for row in rows])
    except Exception as e:
        print(f"❌ Ошибка в get_settings: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/settings', methods=['POST'])
@admin_required
def set_settings():
    try:
        ensure_settings_table()
        data = request.json
        key = data.get('key')
        value = data.get('value')
        if not key:
            return jsonify({'error': 'Ключ обязателен'}), 400
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (key, value))
        conn.commit()
        conn.close()
        action = 'toggle_module' if key.startswith('module_') else 'change_setting'
        log_user_activity(session['user_id'], session.get('display_name') or session.get('username'),
                          action, 'setting', None, f"Изменена настройка {key} = {value}")
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в set_settings: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/settings/<key>', methods=['GET'])
def get_setting(key):
    try:
        ensure_settings_table()
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT value FROM settings WHERE key = ?", (key,))
        row = cursor.fetchone()
        conn.close()
        if row:
            return jsonify({'value': row['value']})
        return jsonify({'value': None})
    except Exception as e:
        print(f"❌ Ошибка в get_setting({key}): {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  API: СМЕНА ПАРОЛЯ (для всех пользователей)
# ======================================================

@app.route('/api/user/change-password', methods=['POST'])
@login_required
def change_password():
    try:
        data = request.json
        old_password = data.get('old_password', '').strip()
        new_password = data.get('new_password', '').strip()

        if not old_password or not new_password:
            return jsonify({'error': 'Заполните все поля'}), 400
        if len(new_password) < 6:
            return jsonify({'error': 'Новый пароль должен содержать минимум 6 символов'}), 400

        user_id = session['user_id']
        conn = get_users_db()
        cursor = conn.cursor()
        cursor.execute("SELECT password_hash FROM users WHERE id = ?", (user_id,))
        row = cursor.fetchone()
        if not row:
            conn.close()
            return jsonify({'error': 'Пользователь не найден'}), 404

        current_hash = row['password_hash']
        if current_hash != hashlib.sha256(old_password.encode()).hexdigest():
            conn.close()
            return jsonify({'error': 'Текущий пароль введён неверно'}), 400

        new_hash = hashlib.sha256(new_password.encode()).hexdigest()
        cursor.execute("UPDATE users SET password_hash = ? WHERE id = ?", (new_hash, user_id))
        conn.commit()
        conn.close()
        log_user_activity(user_id, session.get('display_name') or session.get('username'),
                          'change_password', 'user', user_id, 'Пароль изменён')
        return jsonify({'success': True})
    except Exception as e:
        print(f"❌ Ошибка в change_password: {e}")
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# ======================================================
#  ЗАПУСК
# ======================================================
check_and_fix_incidents_table()
check_and_fix_transport_tables()
check_and_fix_users_table()

if __name__ == '__main__':
    print("="*60)
    print("🚀 ДИСПЕТЧЕРСКАЯ — ЗАПУСК СЕРВЕРА")
    print("="*60)
    print(f"\n📁 БД инцидентов: {DB_PATH}")
    print(f"📁 БД транспорта: {DB_TRANSPORT_PATH}")
    print(f"📁 БД пользователей (и всё остальное): {DB_USERS_PATH}")
    print("\n🔍 ДИАГНОСТИКА...")
    diagnose_db(DB_PATH, "Инциденты")
    diagnose_db(DB_TRANSPORT_PATH, "Транспорт")
    diagnose_db(DB_USERS_PATH, "Пользователи")
    print("\n🔄 СОЗДАНИЕ ТАБЛИЦ...")
    check_and_fix_incidents_table()
    check_and_fix_transport_tables()
    check_and_fix_users_table()
    print("\n🔍 ДИАГНОСТИКА ПОСЛЕ СОЗДАНИЯ...")
    diagnose_db(DB_PATH, "Инциденты")
    diagnose_db(DB_TRANSPORT_PATH, "Транспорт")
    diagnose_db(DB_USERS_PATH, "Пользователи")
    local_ip = get_local_ip()
    print("\n✅ СЕРВЕР ЗАПУЩЕН!")
    print(f"   http://localhost:5000")
    print(f"   http://{local_ip}:5000")
    print(f"   http://localhost:5000/admin")
    print("\n👤 Админ: admin / admin123")
    print("="*60)
    app.run(debug=True, host='0.0.0.0', port=5000)