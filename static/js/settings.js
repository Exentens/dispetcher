// settings.js — добавлено отображение кнопки админ-панели для администратора
/*
  Файл: static/js/settings.js
  Логика страницы настроек (смена пароля, отображение профиля, админ-кнопка)
*/
function initSettings() {
    console.log('✅ initSettings вызван');
    loadUserProfile();

    // Привязываем функции показа/скрытия пароля
    window.toggleOldPassword = function() {
        togglePasswordVisibility('oldPassword', 'oldPasswordIcon');
    };
    window.toggleNewPassword = function() {
        togglePasswordVisibility('newPassword', 'newPasswordIcon');
    };
    window.toggleConfirmPassword = function() {
        togglePasswordVisibility('confirmPassword', 'confirmPasswordIcon');
    };
}

function togglePasswordVisibility(inputId, iconId) {
    const input = document.getElementById(inputId);
    const icon = document.getElementById(iconId);
    if (!input || !icon) return;
    if (input.type === 'password') {
        input.type = 'text';
        icon.className = 'fas fa-eye-slash';
    } else {
        input.type = 'password';
        icon.className = 'fas fa-eye';
    }
}

function loadUserProfile() {
    fetch('/api/auth/me', { credentials: 'include' })
        .then(r => r.json())
        .then(user => {
            if (user && !user.error) {
                document.getElementById('settingsUsername').textContent = user.display_name || user.username;
                document.getElementById('settingsRole').textContent = user.role || 'Наблюдатель';
                // Показываем кнопку админ-панели, если роль администратор
                const adminCard = document.getElementById('adminPanelCard');
                if (adminCard) {
                    adminCard.style.display = (user.role === 'Администратор') ? 'block' : 'none';
                }
            } else {
                window.location.href = '/login';
            }
        })
        .catch(() => {
            window.location.href = '/login';
        });
}

function changePassword(e) {
    e.preventDefault();
    const oldPassword = document.getElementById('oldPassword').value.trim();
    const newPassword = document.getElementById('newPassword').value.trim();
    const confirmPassword = document.getElementById('confirmPassword').value.trim();
    const messageEl = document.getElementById('passwordMessage');
    const btn = document.getElementById('changePasswordBtn');

    messageEl.style.display = 'none';
    messageEl.className = '';

    if (!oldPassword || !newPassword || !confirmPassword) {
        showMessage('Заполните все поля', 'error');
        return;
    }
    if (newPassword.length < 6) {
        showMessage('Новый пароль должен содержать минимум 6 символов', 'error');
        return;
    }
    if (newPassword !== confirmPassword) {
        showMessage('Пароли не совпадают', 'error');
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Сохранение...';

    fetch('/api/user/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
            old_password: oldPassword,
            new_password: newPassword
        })
    })
    .then(r => r.json())
    .then(data => {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-save"></i> Сохранить пароль';
        if (data.success) {
            showMessage('✅ Пароль успешно изменён', 'success');
            document.getElementById('oldPassword').value = '';
            document.getElementById('newPassword').value = '';
            document.getElementById('confirmPassword').value = '';
        } else {
            showMessage('❌ ' + (data.error || 'Ошибка изменения пароля'), 'error');
        }
    })
    .catch(err => {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-save"></i> Сохранить пароль';
        showMessage('❌ Ошибка соединения с сервером', 'error');
    });
}

function showMessage(text, type) {
    const el = document.getElementById('passwordMessage');
    el.textContent = text;
    el.className = type;
    el.style.display = 'block';
}

// Экспорт для глобального использования
window.initSettings = initSettings;
window.changePassword = changePassword;

console.log('✅ settings.js загружен');