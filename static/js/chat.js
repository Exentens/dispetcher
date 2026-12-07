// ============================================================
//  chat.js — Полная логика Мессенджера (финальная версия)
// ============================================================

// Функция определения мобильного устройства — синхронизирована с CSS (до 1279px)
function isMobile() {
    return window.innerWidth <= 1279;
}
// Делаем глобально доступной
window.isMobile = isMobile;

var currentChatId = null;
var chatInterval = null;
var currentUserId = null;
var currentUserName = '';
var selectedMessages = {};
var selectMode = false;
var galleryImages = [];
var galleryIndex = 0;
var currentMessages = [];
var messagesCache = {};

// Дополнительные переменные для информации о чате
var currentChatType = null;
var currentChatParticipants = [];
var currentChatPartnerId = null;
var currentChatPartner = null;
var pinnedChats = JSON.parse(localStorage.getItem('pinnedChats') || '[]');

// Кеш для изображений (blob URL)
var imageCache = {};
// Для сохранения позиции скролла при обновлении страницы
var scrollPositionBeforeUpdate = 0;
// Флаг первого рендера для чата
var isFirstRender = true;
// Флаг нового выбора чата (чтобы прокручивать вниз при переключении)
var isNewChatSelection = false;
// Счетчик непрочитанных сообщений
var unreadCounts = {};

// Флаг, что нужно прокрутить вниз после загрузки изображений
var needsScrollDown = false;

var avatarColors = [
    '#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6',
    '#1abc9c', '#e67e22', '#e84393', '#00b894', '#6c5ce7',
    '#fd79a8', '#0984e3', '#00cec9', '#fdcb6e', '#e17055'
];

function getAvatarColor(name) {
    var hash = 0;
    for (var i = 0; i < name.length; i++) {
        hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return avatarColors[Math.abs(hash) % avatarColors.length];
}

function initChat() {
    console.log('✅ initChat вызван');

    // Восстанавливаем позицию скролла, если она была сохранена в sessionStorage
    var savedScroll = sessionStorage.getItem('chatScrollPosition');
    if (savedScroll) {
        scrollPositionBeforeUpdate = parseInt(savedScroll, 10);
        sessionStorage.removeItem('chatScrollPosition');
    }

    fetch('/api/auth/me')
        .then(r => r.json())
        .then(user => {
            if (user && !user.error) {
                currentUserId = user.id;
                currentUserName = user.display_name || user.username;
                console.log('👤 Текущий пользователь:', currentUserName, '(ID:', currentUserId, ')');
                loadChats();
                loadFavorites();
                loadAllUsers();
                loadUnreadCounts();
            } else {
                showToast('Ошибка авторизации', 'error');
            }
        })
        .catch(err => console.error(err));

    var createBtn = document.getElementById('createChatBtn');
    if (createBtn) createBtn.onclick = openCreateChatModal;
    var closeBtn = document.getElementById('closeChatModalBtn');
    if (closeBtn) closeBtn.onclick = closeCreateChatModal;
    var cancelBtn = document.getElementById('cancelChatBtn');
    if (cancelBtn) cancelBtn.onclick = closeCreateChatModal;
    var form = document.getElementById('createChatForm');
    if (form) form.onsubmit = createChat;
    var overlay = document.getElementById('createChatModal');
    if (overlay) overlay.addEventListener('click', function(e) {
        if (e.target === this) closeCreateChatModal();
    });

    var galleryOverlay = document.getElementById('imageGallery');
    if (galleryOverlay) {
        galleryOverlay.addEventListener('click', function(e) {
            if (e.target === this) closeGallery();
        });
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') closeGallery();
            if (e.key === 'ArrowRight' && galleryImages.length > 0) nextImage();
            if (e.key === 'ArrowLeft' && galleryImages.length > 0) prevImage();
        });
    }

    document.getElementById('chatBackBtn')?.addEventListener('click', function() {
        closeChatOnMobile();
    });

    document.getElementById('chatSearchBtn')?.addEventListener('click', function() {
        openSearchModal();
    });

    document.getElementById('chatMenuBtn')?.addEventListener('click', function(e) {
        e.stopPropagation();
        var dropdown = document.getElementById('chatMenuDropdown');
        if (dropdown) {
            positionChatMenuDropdown();
            dropdown.style.display = dropdown.style.display === 'block' ? 'none' : 'block';
            var pinLabel = document.getElementById('pinChatLabel');
            if (pinLabel) {
                pinLabel.textContent = currentChatId && pinnedChats.includes(currentChatId) ? 'Открепить чат' : 'Закрепить чат';
            }
        }
    });
    document.addEventListener('click', function() {
        var dropdown = document.getElementById('chatMenuDropdown');
        if (dropdown) dropdown.style.display = 'none';
    });

    document.getElementById('attachmentsModal')?.addEventListener('click', function(e) {
        if (e.target === this) closeAttachmentsModal();
    });
    document.getElementById('searchModal')?.addEventListener('click', function(e) {
        if (e.target === this) closeSearchModal();
    });

    // Кнопка редактирования чата (группового)
    document.getElementById('chatEditBtn')?.addEventListener('click', function() {
        openEditChatModal();
    });

    // Кнопка скролла вниз
    var scrollDownBtn = document.getElementById('scrollDownBtn');
    if (scrollDownBtn) {
        scrollDownBtn.addEventListener('click', function() {
            var container = document.getElementById('chatMessagesContainer');
            if (container) {
                container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
            }
        });
    }

    // Отслеживание скролла для показа/скрытия кнопки
    var messagesContainer = document.getElementById('chatMessagesContainer');
    if (messagesContainer) {
        messagesContainer.addEventListener('scroll', function() {
            var btn = document.getElementById('scrollDownBtn');
            if (!btn) return;
            var atBottom = this.scrollTop + this.clientHeight >= this.scrollHeight - 50;
            btn.style.display = atBottom ? 'none' : 'flex';
        });
    }

    if (chatInterval) clearInterval(chatInterval);
    chatInterval = setInterval(function() {
        if (currentChatId && currentUserId) {
            refreshMessages(currentChatId);
        }
        if (currentUserId) {
            loadChats();
            loadUnreadCounts();
        }
    }, 5000);

    // Сохраняем позицию скролла перед перезагрузкой страницы
    window.addEventListener('beforeunload', function() {
        var container = document.getElementById('chatMessagesContainer');
        if (container) {
            sessionStorage.setItem('chatScrollPosition', container.scrollTop);
        }
    });
}

var allUsersMap = {};

function loadAllUsers() {
    // Используем эндпоинт, доступный всем авторизованным пользователям, чтобы избежать 403
    apiGet('/api/users/chat-list')
        .then(users => {
            if (users) {
                allUsersMap = {};
                users.forEach(u => {
                    allUsersMap[u.id] = u;
                });
            }
        })
        .catch(() => {});
}

function loadUnreadCounts() {
    if (!currentUserId) return;
    apiGet('/api/chats/unread')
        .then(data => {
            if (data) {
                unreadCounts = {};
                data.forEach(item => {
                    unreadCounts[item.chat_id] = item.count;
                });
                updateChatListUnread();
            }
        })
        .catch(() => {
            // Игнорируем ошибки (например, 403), чтобы не засорять консоль
        });
}

function updateChatListUnread() {
    var items = document.querySelectorAll('.chat-item');
    items.forEach(function(item) {
        var chatId = parseInt(item.dataset.id);
        var count = unreadCounts[chatId] || 0;
        var badge = item.querySelector('.chat-unread');
        if (count > 0) {
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'chat-unread';
                var deleteBtn = item.querySelector('.chat-delete');
                if (deleteBtn) {
                    item.insertBefore(badge, deleteBtn);
                } else {
                    item.appendChild(badge);
                }
            }
            badge.textContent = count > 99 ? '99+' : count;
            badge.style.display = 'inline-block';
        } else {
            if (badge) badge.style.display = 'none';
        }
    });
}

function loadChats() {
    if (!currentUserId) return;
    apiGet('/api/chats')
        .then(data => {
            var list = document.getElementById('chatList');
            if (!list) return;
            if (!data || data.length === 0) {
                list.innerHTML = '<div style="color:#7a8aa0;padding:10px;text-align:center;">Нет чатов</div>';
                return;
            }
            var sorted = data.slice().sort(function(a, b) {
                var aPinned = pinnedChats.includes(a.id) ? 0 : 1;
                var bPinned = pinnedChats.includes(b.id) ? 0 : 1;
                return aPinned - bPinned;
            });
            list.innerHTML = sorted.map(chat => {
                var name = chat.participants || 'Чат';
                var last = chat.last_message || '';
                var active = (currentChatId === chat.id) ? 'active' : '';
                var color = getAvatarColor(name);
                var initials = name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0,2);
                var isPinned = pinnedChats.includes(chat.id);
                var pinIcon = isPinned ? '<span class="chat-pin-indicator"><i class="fas fa-thumbtack"></i></span>' : '';
                var unread = unreadCounts[chat.id] || 0;
                var unreadBadge = unread > 0 ? `<span class="chat-unread">${unread > 99 ? '99+' : unread}</span>` : '';
                var avatarHtml = '';
                if (chat.avatar) {
                    avatarHtml = `<img src="${chat.avatar}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
                }
                // Для чата "Избранное" добавляем специальную метку
                var isSelf = (chat.type === 'self');
                var selfLabel = isSelf ? ' ⭐' : '';
                return `<div class="chat-item ${active}" data-id="${chat.id}" data-type="${chat.type || 'private'}">
                    <div class="chat-avatar ${isPinned ? 'pinned' : ''}" style="background:${color};overflow:hidden;">
                        ${avatarHtml || initials}
                    </div>
                    <div class="chat-info" onclick="selectChat(${chat.id})">
                        <div class="chat-name">${name}${selfLabel}</div>
                        <div class="chat-last">${last}</div>
                    </div>
                    ${pinIcon}
                    ${unreadBadge}
                    ${isSelf ? '' : `<button class="chat-delete" onclick="event.stopPropagation(); deleteChat(${chat.id})" title="Удалить чат"><i class="fas fa-times"></i></button>`}
                </div>`;
            }).join('');
            updateChatListUnread();
        });
}

function deleteChat(chatId) {
    // Запрещаем удаление чата "Избранное" (self)
    var chatItem = document.querySelector(`.chat-item[data-id="${chatId}"]`);
    if (chatItem && chatItem.dataset.type === 'self') {
        showToast('Чат "Избранное" нельзя удалить', 'error');
        return;
    }
    if (!confirm('Удалить этот чат? Все сообщения будут удалены.')) return;
    fetch('/api/chats/' + chatId, {
        method: 'DELETE',
        credentials: 'include'
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('Чат удалён', 'success');
            pinnedChats = pinnedChats.filter(id => id !== chatId);
            localStorage.setItem('pinnedChats', JSON.stringify(pinnedChats));
            delete messagesCache[chatId];
            if (currentChatId === chatId) {
                currentChatId = null;
                resetChatWindow();
            }
            loadChats();
        } else {
            showToast('Ошибка удаления чата', 'error');
        }
    });
}

function resetChatWindow() {
    var windowEl = document.getElementById('chatWindow');
    if (!windowEl) return;
    windowEl.innerHTML = `
        <div id="chatHeader" style="display:none;padding:10px 20px;border-bottom:1px solid var(--border-color);background:var(--bg-secondary);">
            <div style="display:flex;align-items:center;justify-content:space-between;">
                <div style="display:flex;align-items:center;gap:10px;">
                    <button id="chatBackBtn" class="chat-back-btn" style="display:none;background:none;border:none;color:#7a8aa0;font-size:18px;cursor:pointer;padding:4px 8px;">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <div id="chatHeaderAvatar" style="width:36px;height:36px;border-radius:50%;background:var(--accent-gradient);display:flex;align-items:center;justify-content:center;font-size:16px;color:white;flex-shrink:0;overflow:hidden;">
                        <img id="chatHeaderAvatarImg" style="width:100%;height:100%;object-fit:cover;display:none;">
                        <span id="chatHeaderAvatarText">Ч</span>
                    </div>
                    <div id="chatHeaderInfo" style="display:flex;flex-direction:column;">
                        <span id="chatPartnerName" style="font-weight:600;font-size:16px;"></span>
                        <span id="chatPartnerStatus" style="font-size:12px;color:#7a8aa0;"></span>
                    </div>
                </div>
                <div style="display:flex;gap:10px;align-items:center;">
                    <button id="chatEditBtn" class="chat-header-btn" title="Редактировать чат" style="display:none;">
                        <i class="fas fa-pen"></i>
                    </button>
                    <button id="chatSearchBtn" class="chat-header-btn" title="Поиск"><i class="fas fa-search"></i></button>
                    <button id="chatMenuBtn" class="chat-header-btn" title="Действия"><i class="fas fa-ellipsis-v"></i></button>
                </div>
            </div>
            <div id="chatMenuDropdown" style="display:none;position:absolute;right:20px;top:50px;background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:8px;padding:6px 0;min-width:180px;z-index:100;box-shadow:var(--shadow);">
                <button class="dropdown-item" onclick="togglePinChat()"><i class="fas fa-thumbtack"></i> <span id="pinChatLabel">Закрепить чат</span></button>
                <button class="dropdown-item" onclick="showAttachments()"><i class="fas fa-paperclip"></i> Показать вложения</button>
                <button class="dropdown-item" onclick="clearChatHistory()"><i class="fas fa-eraser"></i> Очистить историю</button>
            </div>
        </div>
        <div class="chat-messages" id="chatMessagesContainer"></div>
        <button id="scrollDownBtn" class="scroll-down-btn" style="display:none;position:absolute;bottom:80px;right:20px;width:40px;height:40px;border-radius:50%;background:var(--accent-gradient);color:white;border:none;font-size:18px;cursor:pointer;box-shadow:0 2px 12px rgba(0,0,0,0.3);z-index:100;">
            <i class="fas fa-arrow-down"></i>
        </button>
        <div id="chatInputArea" class="chat-input-area">
            <input type="text" id="chatMessageInput" placeholder="Сообщение..." onkeydown="if(event.key==='Enter') sendMessage()">
            <label for="fileInput" class="file-label" title="Прикрепить изображение">
                <i class="fas fa-image"></i>
            </label>
            <input type="file" id="fileInput" accept="image/*" style="display:none;" onchange="onFileSelected(this)">
            <button onclick="sendMessage()">Отправить</button>
        </div>
        <div id="filePreviewContainer" style="display:none; padding: 6px 20px; background: var(--bg-secondary); border-top: 1px solid var(--border-color);">
            <div style="display:flex;align-items:center;gap:10px;">
                <img id="filePreviewImg" style="max-height:50px;max-width:80px;border-radius:4px;border:1px solid var(--border-color);">
                <span id="filePreviewName" style="font-size:12px;color:#7a8aa0;"></span>
                <button onclick="clearFilePreview()" style="background:none;border:none;color:#ff4757;cursor:pointer;font-size:16px;">✕</button>
            </div>
        </div>
        <div id="bulkActions" style="display:none;gap:8px;padding:6px 16px;background:rgba(74,138,223,0.1);border-radius:6px;align-items:center;">
            <span id="selectedCount" style="font-size:12px;color:#7a8aa0;"></span>
            <button onclick="bulkDelete()" title="Удалить"><i class="fas fa-trash"></i></button>
            <button onclick="bulkImportant()" title="Важное"><i class="fas fa-star"></i></button>
            <button onclick="bulkForward()" title="Переслать"><i class="fas fa-share"></i></button>
            <button onclick="toggleSelectMode()" title="Отменить выбор"><i class="fas fa-times"></i></button>
        </div>
    `;
    document.getElementById('chatBackBtn')?.addEventListener('click', function() {
        closeChatOnMobile();
    });
    document.getElementById('chatSearchBtn')?.addEventListener('click', function() {
        openSearchModal();
    });
    document.getElementById('chatMenuBtn')?.addEventListener('click', function(e) {
        e.stopPropagation();
        var dropdown = document.getElementById('chatMenuDropdown');
        if (dropdown) {
            positionChatMenuDropdown();
            dropdown.style.display = dropdown.style.display === 'block' ? 'none' : 'block';
            var pinLabel = document.getElementById('pinChatLabel');
            if (pinLabel) {
                pinLabel.textContent = currentChatId && pinnedChats.includes(currentChatId) ? 'Открепить чат' : 'Закрепить чат';
            }
        }
    });
    document.addEventListener('click', function() {
        var dropdown = document.getElementById('chatMenuDropdown');
        if (dropdown) dropdown.style.display = 'none';
    });
    document.getElementById('chatEditBtn')?.addEventListener('click', function() {
        openEditChatModal();
    });
    var scrollDownBtn = document.getElementById('scrollDownBtn');
    if (scrollDownBtn) {
        scrollDownBtn.addEventListener('click', function() {
            var container = document.getElementById('chatMessagesContainer');
            if (container) {
                container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
            }
        });
    }
    var messagesContainer = document.getElementById('chatMessagesContainer');
    if (messagesContainer) {
        messagesContainer.addEventListener('scroll', function() {
            var btn = document.getElementById('scrollDownBtn');
            if (!btn) return;
            var atBottom = this.scrollTop + this.clientHeight >= this.scrollHeight - 50;
            btn.style.display = atBottom ? 'none' : 'flex';
        });
    }
    var container = document.querySelector('.chat-container');
    if (container) container.classList.remove('mobile-chat-open');
    currentMessages = [];
}

function closeChatOnMobile() {
    // Используем глобальную функцию isMobile
    if (typeof isMobile === 'function' && isMobile()) {
        var container = document.querySelector('.chat-container');
        if (container) container.classList.remove('mobile-chat-open');
        currentChatId = null;
        document.querySelectorAll('.chat-item').forEach(el => el.classList.remove('active'));
    }
}

function selectChat(id) {
    if (!currentUserId) return;
    console.log('🔍 selectChat вызван для id:', id);
    currentChatId = id;
    isNewChatSelection = true;
    needsScrollDown = true; // принудительно прокрутим вниз
    selectedMessages = {};
    selectMode = false;
    document.querySelectorAll('.chat-item').forEach(el => el.classList.remove('active'));
    var item = document.querySelector(`.chat-item[data-id="${id}"]`);
    if (item) item.classList.add('active');

    // Сбрасываем непрочитанные для этого чата
    if (unreadCounts[id]) {
        unreadCounts[id] = 0;
        updateChatListUnread();
        fetch('/api/chats/' + id + '/read', { method: 'POST', credentials: 'include' }).catch(() => {});
    }

    // Проверка мобильности с защитой
    if (typeof isMobile === 'function' && isMobile()) {
        var container = document.querySelector('.chat-container');
        if (container) container.classList.add('mobile-chat-open');
        var backBtn = document.getElementById('chatBackBtn');
        if (backBtn) backBtn.style.display = 'block';
    }

    apiGet('/api/chats')
        .then(chats => {
            if (chats) {
                var chatInfo = chats.find(c => c.id === id);
                if (chatInfo) {
                    currentChatType = chatInfo.type || 'private';
                    console.log('📌 currentChatType:', currentChatType);
                    var editBtn = document.getElementById('chatEditBtn');
                    if (editBtn) {
                        editBtn.style.display = (chatInfo.type === 'group') ? 'inline-flex' : 'none';
                    }
                    // Для чата "Избранное" (self) не нужно получать участников, просто покажем
                    if (currentChatType === 'self') {
                        updateChatHeader(null, chatInfo);
                        loadMessages(id);
                        return;
                    }
                    fetch('/api/chats/' + id + '/members')
                        .then(r => r.json())
                        .then(members => {
                            if (members) {
                                currentChatParticipants = members;
                                var partner = members.find(m => m.id !== currentUserId);
                                currentChatPartner = partner || null;
                                if (partner) {
                                    currentChatPartnerId = partner.id;
                                }
                                updateChatHeader(partner, chatInfo);
                            }
                        })
                        .catch(() => {
                            updateChatHeader(null, chatInfo);
                        });
                }
            }
            loadMessages(id);
        });
}

function updateChatHeader(partner, chatInfo) {
    console.log('🔄 updateChatHeader вызван, currentChatType:', currentChatType);
    var header = document.getElementById('chatHeader');
    var nameEl = document.getElementById('chatPartnerName');
    var statusEl = document.getElementById('chatPartnerStatus');
    var backBtn = document.getElementById('chatBackBtn');
    var avatarContainer = document.getElementById('chatHeaderAvatar');
    var avatarImg = document.getElementById('chatHeaderAvatarImg');
    var avatarText = document.getElementById('chatHeaderAvatarText');
    if (!header || !nameEl || !statusEl) {
        console.warn('⚠️ Элементы шапки не найдены');
        return;
    }

    var displayName = '';
    var avatarData = null;
    if (currentChatType === 'private' && partner) {
        displayName = partner.display_name || partner.username;
        var userData = allUsersMap[partner.id];
        if (userData && userData.last_login) {
            var lastLogin = new Date(userData.last_login);
            var now = new Date();
            var diff = Math.floor((now - lastLogin) / 1000);
            var statusText = '';
            if (diff < 60) {
                statusText = 'был(а) только что';
            } else if (diff < 3600) {
                var mins = Math.floor(diff / 60);
                statusText = 'был(а) ' + mins + ' мин назад';
            } else if (diff < 86400) {
                var hours = Math.floor(diff / 3600);
                statusText = 'был(а) ' + hours + ' ч назад';
            } else {
                statusText = 'был(а) ' + lastLogin.toLocaleDateString('ru-RU');
            }
            statusEl.textContent = statusText;
        } else {
            statusEl.textContent = 'статус неизвестен';
        }
        avatarData = { name: displayName };
    } else if (currentChatType === 'group') {
        displayName = chatInfo ? chatInfo.name || 'Групповой чат' : 'Групповой чат';
        var count = currentChatParticipants ? currentChatParticipants.length : 0;
        statusEl.textContent = 'Участников: ' + count;
        if (chatInfo && chatInfo.avatar) {
            avatarData = { image: chatInfo.avatar };
        } else {
            avatarData = { name: displayName };
        }
    } else if (currentChatType === 'self') {
        displayName = 'Избранное';
        statusEl.textContent = 'Личный чат';
        avatarData = { name: displayName };
    } else {
        header.style.display = 'none';
        return;
    }

    console.log('📌 Отображаем шапку с именем:', displayName);
    nameEl.textContent = displayName;
    header.style.display = 'block';

    if (avatarContainer) {
        if (avatarData && avatarData.image) {
            avatarImg.src = avatarData.image;
            avatarImg.style.display = 'block';
            avatarText.style.display = 'none';
        } else if (avatarData && avatarData.name) {
            avatarImg.style.display = 'none';
            avatarText.style.display = 'flex';
            var initials = avatarData.name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0,2);
            avatarText.textContent = initials;
            avatarContainer.style.background = getAvatarColor(avatarData.name);
        } else {
            avatarImg.style.display = 'none';
            avatarText.style.display = 'flex';
            avatarText.textContent = 'Ч';
            avatarContainer.style.background = 'var(--accent-gradient)';
        }
    }

    if (typeof isMobile === 'function' && isMobile() && backBtn) {
        backBtn.style.display = 'block';
    }
}

function loadMessages(chatId) {
    if (!currentUserId) return;
    
    if (messagesCache[chatId]) {
        console.log('📦 Загружено из кэша для чата', chatId);
        currentMessages = messagesCache[chatId];
        renderMessages(chatId);
        return;
    }
    
    apiGet('/api/chats/' + chatId + '/messages')
        .then(data => {
            if (data) {
                currentMessages = data;
                messagesCache[chatId] = data;
                renderMessages(chatId);
            }
        })
        .catch(err => console.error('Ошибка загрузки сообщений:', err));
}

function refreshMessages(chatId) {
    if (!currentUserId || chatId !== currentChatId) return;
    apiGet('/api/chats/' + chatId + '/messages')
        .then(data => {
            if (data) {
                var oldLength = currentMessages.length;
                currentMessages = data;
                messagesCache[chatId] = data;
                if (data.length !== oldLength) {
                    renderMessages(chatId);
                } else {
                    loadMessageImages();
                }
            }
        })
        .catch(err => console.error('Ошибка обновления сообщений:', err));
}

function renderMessages(chatId) {
    var data = currentMessages;
    var windowEl = document.getElementById('chatWindow');
    if (!windowEl) return;

    var input = document.getElementById('chatMessageInput');
    var savedText = input ? input.value : '';

    var msgsContainer = document.getElementById('chatMessagesContainer');

    if (!msgsContainer) {
        resetChatWindow();
        msgsContainer = document.getElementById('chatMessagesContainer');
        if (!msgsContainer) return;
    }

    var scrollPos = msgsContainer.scrollTop;
    var wasAtBottom = (scrollPos + msgsContainer.clientHeight >= msgsContainer.scrollHeight - 50);
    var isAtBottom = wasAtBottom;

    if (scrollPositionBeforeUpdate > 0) {
        scrollPos = scrollPositionBeforeUpdate;
        wasAtBottom = false;
    }

    var isPrivate = (currentChatType === 'private');

    var html = '';
    if (!data || data.length === 0) {
        html = '<div style="color:#7a8aa0;text-align:center;padding:20px;">Нет сообщений</div>';
    } else {
        var today = new Date().toDateString();
        var yesterday = new Date(Date.now() - 86400000).toDateString();
        var lastDate = null;
        galleryImages = [];
        data.forEach(msg => {
            if (msg.has_image) {
                galleryImages.push({ id: msg.id, url: null });
            }
        });

        data.forEach(msg => {
            var msgDate = new Date(msg.created_at);
            var dateStr = msgDate.toDateString();
            var displayDate = '';
            if (dateStr !== lastDate) {
                if (dateStr === today) displayDate = 'Сегодня';
                else if (dateStr === yesterday) displayDate = 'Вчера';
                else displayDate = msgDate.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
                html += `<div class="date-divider">${displayDate}</div>`;
                lastDate = dateStr;
            }
            var isMe = msg.user_id == currentUserId;
            var author = msg.author || 'Пользователь';
            var time = msgDate.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
            var initials = author.split(' ').map(w => w[0]).join('').toUpperCase().slice(0,2);
            var color = getAvatarColor(author);
            var checked = selectedMessages[msg.id] ? 'checked' : '';

            var msgClass = isMe ? 'me' : 'other';

            html += `<div class="message-item ${msgClass}" data-id="${msg.id}" style="position:relative;">`;
            if (selectMode) {
                html += `<input type="checkbox" class="msg-select-checkbox" data-id="${msg.id}" ${checked} onchange="toggleSelectMessage(${msg.id})">`;
            }
            if (!isPrivate && !isMe) {
                html += `<div class="msg-avatar" style="background:${color};">${initials}</div>`;
            }
            html += `<div class="msg-container">`;
            if (!isPrivate) {
                html += `<span class="msg-author">${author}</span>`;
            }
            if (msg.forwarded_from) {
                html += `<div class="msg-forwarded"><i class="fas fa-share"></i> Переслано</div>`;
            }
            html += `<div class="msg-bubble">`;
            html += `<div class="msg-text">${msg.text || ''}</div>`;
            if (msg.has_image && msg.image_name) {
                html += `<img data-message-id="${msg.id}" class="msg-image" alt="${msg.image_name}" loading="lazy" decoding="async" style="display:block;max-width:100%;max-height:320px;width:auto;height:auto;border-radius:6px;margin-top:4px;cursor:pointer;" onclick="openGallery(${galleryImages.findIndex(g => g.id === msg.id)})">`;
            }
            html += `</div>`;
            
            // Время с пометкой (ред.) если отредактировано
            var timeWithEdit = time;
            if (msg.edited_at) {
                timeWithEdit += ' (ред.)';
            }
            html += `<div class="msg-time">${timeWithEdit}</div>`;
            
            html += `<div class="msg-actions-cloud" style="right:-6px; left:auto; top:-4px;">`;
            // Кнопка редактирования только для своих сообщений
            if (isMe) {
                html += `<button class="edit-btn" onclick="openEditMessageModal(${msg.id})" title="Редактировать"><i class="fas fa-pen"></i></button>`;
            }
            html += `<button class="more-btn" onclick="toggleMsgDropdown(${msg.id}, event)" title="Ещё"><i class="fas fa-ellipsis-h"></i></button>`;
            html += `</div>`;
            
            html += `<div class="msg-dropdown" id="msg-dropdown-${msg.id}">`;
            html += `<button class="dropdown-item" onclick="toggleSelectMessage(${msg.id}); closeMsgDropdown(${msg.id})"><i class="fas fa-check-circle"></i> Выбрать</button>`;
            html += `<button class="dropdown-item" onclick="toggleImportantMessage(${msg.id}); closeMsgDropdown(${msg.id})"><i class="fas fa-star"></i> ${msg.important ? 'Убрать важное' : 'Сделать важным'}</button>`;
            html += `<button class="dropdown-item" onclick="toggleFavoriteMessage(${msg.id}); closeMsgDropdown(${msg.id})"><i class="fas fa-bookmark"></i> ${msg.favorited ? 'Убрать из избранного' : 'В избранное'}</button>`;
            html += `<button class="dropdown-item" onclick="forwardMessage(${msg.id}); closeMsgDropdown(${msg.id})"><i class="fas fa-share"></i> Переслать</button>`;
            if (isMe || window.currentUserRole === 'Администратор') {
                html += `<button class="dropdown-item" onclick="deleteMessage(${msg.id}); closeMsgDropdown(${msg.id})"><i class="fas fa-trash"></i> Удалить</button>`;
            }
            html += `<button class="dropdown-item" onclick="reportMessage(${msg.id}); closeMsgDropdown(${msg.id})"><i class="fas fa-flag"></i> Пожаловаться</button>`;
            html += `</div>`;

            html += `</div>`;
            html += `</div>`;
        });
    }
    msgsContainer.innerHTML = html;

    var shouldScrollDown = false;
    
    if (isNewChatSelection) {
        shouldScrollDown = true;
        isNewChatSelection = false;
    } else if (scrollPositionBeforeUpdate > 0) {
        var maxScroll = msgsContainer.scrollHeight - msgsContainer.clientHeight;
        var target = Math.min(scrollPositionBeforeUpdate, maxScroll);
        msgsContainer.scrollTop = target;
        scrollPositionBeforeUpdate = 0;
    } else if (wasAtBottom) {
        shouldScrollDown = true;
    } else if (isFirstRender) {
        shouldScrollDown = true;
        isFirstRender = false;
    }

    // Устанавливаем флаг для последующей прокрутки после загрузки изображений
    if (shouldScrollDown) {
        needsScrollDown = true;
    }

    // Сразу прокручиваем, если возможно
    if (shouldScrollDown) {
        requestAnimationFrame(function() {
            msgsContainer.scrollTop = msgsContainer.scrollHeight;
        });
    }

    loadMessageImages();

    var restoredInput = document.getElementById('chatMessageInput');
    if (restoredInput) {
        restoredInput.value = savedText;
        restoredInput.focus();
    }

    updateSelectionCounter();

    var btn = document.getElementById('scrollDownBtn');
    if (btn) {
        var atBottom = msgsContainer.scrollTop + msgsContainer.clientHeight >= msgsContainer.scrollHeight - 50;
        btn.style.display = atBottom ? 'none' : 'flex';
    }
}

function loadMessageImages() {
    var images = document.querySelectorAll('#chatMessagesContainer img.msg-image[data-message-id]');
    var loadedCount = 0;
    var totalImages = images.length;
    if (totalImages === 0) {
        // Если изображений нет, но нужна прокрутка, делаем её
        if (needsScrollDown) {
            var container = document.getElementById('chatMessagesContainer');
            if (container) {
                container.scrollTop = container.scrollHeight;
                needsScrollDown = false;
            }
        }
        return;
    }
    images.forEach(function(img) {
        var msgId = img.getAttribute('data-message-id');
        if (!msgId) return;
        if (imageCache[msgId]) {
            img.src = imageCache[msgId];
            img.style.display = 'block';
            loadedCount++;
            if (loadedCount === totalImages && needsScrollDown) {
                var container = document.getElementById('chatMessagesContainer');
                if (container) {
                    container.scrollTop = container.scrollHeight;
                    needsScrollDown = false;
                }
            }
            return;
        }
        fetch('/api/messages/' + msgId + '/image', {
            credentials: 'include'
        })
        .then(function(response) {
            if (!response.ok) {
                throw new Error('Ошибка загрузки: ' + response.status);
            }
            return response.blob();
        })
        .then(function(blob) {
            var url = URL.createObjectURL(blob);
            imageCache[msgId] = url;
            img.src = url;
            img.style.display = 'block';
            var idx = galleryImages.findIndex(g => g.id == msgId);
            if (idx !== -1) {
                galleryImages[idx].url = url;
            }
            loadedCount++;
            if (loadedCount === totalImages && needsScrollDown) {
                var container = document.getElementById('chatMessagesContainer');
                if (container) {
                    container.scrollTop = container.scrollHeight;
                    needsScrollDown = false;
                }
            }
        })
        .catch(function(err) {
            console.error('❌ Ошибка загрузки изображения для msg.id=' + msgId, err);
            img.style.display = 'none';
            var parent = img.parentNode;
            if (parent) {
                var placeholder = document.createElement('div');
                placeholder.style.cssText = 'padding:8px 12px;color:#ff4757;font-size:12px;text-align:center;background:rgba(255,71,87,0.05);border-radius:4px;margin-top:4px;';
                placeholder.textContent = '⚠️ Ошибка загрузки изображения';
                parent.appendChild(placeholder);
            }
            loadedCount++;
            if (loadedCount === totalImages && needsScrollDown) {
                var container = document.getElementById('chatMessagesContainer');
                if (container) {
                    container.scrollTop = container.scrollHeight;
                    needsScrollDown = false;
                }
            }
        });
    });
}

function positionChatMenuDropdown() {
    var btn = document.getElementById('chatMenuBtn');
    var dropdown = document.getElementById('chatMenuDropdown');
    if (!btn || !dropdown) return;
    var rect = btn.getBoundingClientRect();
    dropdown.style.position = 'absolute';
    dropdown.style.right = '20px';
    dropdown.style.top = '50px';
    dropdown.style.left = 'auto';
    dropdown.style.transform = 'none';
}

function toggleMsgDropdown(messageId, event) {
    event.stopPropagation();
    var dropdown = document.getElementById('msg-dropdown-' + messageId);
    if (!dropdown) return;
    document.querySelectorAll('.msg-dropdown.show').forEach(el => {
        if (el.id !== 'msg-dropdown-' + messageId) el.classList.remove('show');
    });
    dropdown.classList.toggle('show');
    if (dropdown.classList.contains('show')) {
        var moreBtn = event.currentTarget;
        var rect = moreBtn.getBoundingClientRect();
        // Привязываем к кнопке "Ещё"
        dropdown.style.position = 'fixed';
        dropdown.style.bottom = (window.innerHeight - rect.top + 6) + 'px';
        dropdown.style.right = (window.innerWidth - rect.right) + 'px';
        dropdown.style.left = 'auto';
        dropdown.style.top = 'auto';
        dropdown.style.transform = 'none';
        setTimeout(function() {
            document.addEventListener('click', closeMsgDropdownOutside);
        }, 10);
    }
}

function closeMsgDropdown(messageId) {
    var dropdown = document.getElementById('msg-dropdown-' + messageId);
    if (dropdown) dropdown.classList.remove('show');
    document.removeEventListener('click', closeMsgDropdownOutside);
}

function closeMsgDropdownOutside(e) {
    if (!e.target.closest('.msg-dropdown') && !e.target.closest('.more-btn')) {
        document.querySelectorAll('.msg-dropdown.show').forEach(el => el.classList.remove('show'));
        document.removeEventListener('click', closeMsgDropdownOutside);
    }
}

// ==================== РЕДАКТИРОВАНИЕ СООБЩЕНИЯ ====================
function openEditMessageModal(messageId) {
    var msg = currentMessages.find(m => m.id === messageId);
    if (!msg) {
        showToast('Сообщение не найдено', 'error');
        return;
    }
    // Проверка, что текущий пользователь — автор
    if (msg.user_id != currentUserId) {
        showToast('Вы не можете редактировать это сообщение', 'error');
        return;
    }
    document.getElementById('editMessageId').value = messageId;
    document.getElementById('editMessageText').value = msg.text || '';
    document.getElementById('editMessageModal').classList.add('show');
}

function closeEditMessageModal() {
    document.getElementById('editMessageModal').classList.remove('show');
}

function saveMessageEdit(e) {
    e.preventDefault();
    var messageId = parseInt(document.getElementById('editMessageId').value);
    var text = document.getElementById('editMessageText').value.trim();
    if (!text) {
        showToast('Текст не может быть пустым', 'error');
        return;
    }
    fetch('/api/messages/' + messageId, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text })
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('✅ Сообщение обновлено', 'success');
            closeEditMessageModal();
            // Принудительно обновляем список сообщений, чтобы сразу показать изменения
            refreshMessages(currentChatId);
        } else {
            showToast('Ошибка: ' + (result.error || 'неизвестная'), 'error');
        }
    })
    .catch(() => showToast('Ошибка соединения', 'error'));
}

// ==================== РЕДАКТИРОВАНИЕ ЧАТА (ГРУППОВОГО) ====================
function openEditChatModal() {
    if (!currentChatId || currentChatType !== 'group') return;
    var chatInfo = null;
    apiGet('/api/chats')
        .then(chats => {
            if (chats) {
                chatInfo = chats.find(c => c.id === currentChatId);
                if (chatInfo) {
                    document.getElementById('editChatId').value = currentChatId;
                    document.getElementById('editChatName').value = chatInfo.name || '';
                    var previewImg = document.getElementById('editChatAvatarImg');
                    var previewText = document.getElementById('editChatAvatarText');
                    if (chatInfo.avatar) {
                        previewImg.src = chatInfo.avatar;
                        previewImg.style.display = 'block';
                        previewText.style.display = 'none';
                    } else {
                        previewImg.style.display = 'none';
                        previewText.style.display = 'flex';
                        var name = chatInfo.name || 'Чат';
                        previewText.textContent = name.charAt(0).toUpperCase();
                    }
                    document.getElementById('editChatModal').classList.add('show');
                }
            }
        });
}

function closeEditChatModal() {
    document.getElementById('editChatModal').classList.remove('show');
}

function previewChatAvatar(input) {
    var file = input.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function(e) {
        var previewImg = document.getElementById('editChatAvatarImg');
        var previewText = document.getElementById('editChatAvatarText');
        previewImg.src = e.target.result;
        previewImg.style.display = 'block';
        previewText.style.display = 'none';
    };
    reader.readAsDataURL(file);
}

function removeChatAvatar() {
    var previewImg = document.getElementById('editChatAvatarImg');
    var previewText = document.getElementById('editChatAvatarText');
    previewImg.src = '';
    previewImg.style.display = 'none';
    previewText.style.display = 'flex';
    var name = document.getElementById('editChatName').value || 'Чат';
    previewText.textContent = name.charAt(0).toUpperCase();
    document.getElementById('editChatAvatarInput').value = '';
}

function saveChatEdit(e) {
    e.preventDefault();
    var chatId = parseInt(document.getElementById('editChatId').value);
    var name = document.getElementById('editChatName').value.trim();
    if (!name) {
        showToast('Введите название чата', 'error');
        return;
    }
    var avatarData = null;
    var avatarImg = document.getElementById('editChatAvatarImg');
    if (avatarImg.style.display !== 'none' && avatarImg.src) {
        avatarData = avatarImg.src;
    }
    var data = { name: name };
    if (avatarData) data.avatar = avatarData;

    fetch('/api/chats/' + chatId, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('✅ Чат обновлён', 'success');
            closeEditChatModal();
            loadChats();
            if (currentChatId === chatId) {
                var chatInfo = { name: name, avatar: avatarData };
                updateChatHeader(null, chatInfo);
            }
        } else {
            showToast('Ошибка: ' + (result.error || 'неизвестная'), 'error');
        }
    })
    .catch(() => showToast('Ошибка соединения', 'error'));
}

// ==================== ПЕРЕСЫЛКА С КОММЕНТАРИЕМ ====================
var forwardMessageIds = [];

function forwardMessage(messageId) {
    forwardMessageIds = [messageId];
    openChatSelectorModal(forwardMessageIds);
}

function openChatSelectorModal(messageIds) {
    forwardMessageIds = messageIds;
    document.getElementById('forwardComment').value = '';
    apiGet('/api/chats')
        .then(chats => {
            var modal = document.getElementById('forwardModal');
            var list = document.getElementById('forwardChatList');
            if (!modal || !list) return;
            list.innerHTML = '';
            chats.forEach(chat => {
                var name = chat.participants || 'Чат';
                list.innerHTML += `<div class="chat-item" onclick="forwardToChat(${chat.id})" style="cursor:pointer;padding:8px 12px;border-radius:4px;hover:background:rgba(255,255,255,0.05);">
                    <strong>${name}</strong>
                </div>`;
            });
            modal.classList.add('show');
        });
}

function closeForwardModal() {
    document.getElementById('forwardModal').classList.remove('show');
    forwardMessageIds = [];
}

function forwardToChat(chatId) {
    var comment = document.getElementById('forwardComment').value.trim();
    var ids = forwardMessageIds;
    if (ids.length === 0) return;
    var promises = ids.map(id => {
        return fetch('/api/messages/' + id + '/forward', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, comment: comment })
        }).then(r => r.json());
    });
    Promise.all(promises)
        .then(results => {
            var success = results.every(r => r.success);
            if (success) {
                showToast('✅ Сообщения пересланы', 'success');
                closeForwardModal();
                selectedMessages = {};
                selectMode = false;
                refreshMessages(currentChatId);
                loadChats();
            } else {
                showToast('Ошибка при пересылке', 'error');
            }
        });
}

function togglePinChat() {
    if (!currentChatId) {
        showToast('Сначала выберите чат', 'error');
        return;
    }
    var index = pinnedChats.indexOf(currentChatId);
    if (index !== -1) {
        pinnedChats.splice(index, 1);
        showToast('Чат откреплён', 'info');
    } else {
        pinnedChats.push(currentChatId);
        showToast('Чат закреплён', 'success');
    }
    localStorage.setItem('pinnedChats', JSON.stringify(pinnedChats));
    loadChats();
    var pinLabel = document.getElementById('pinChatLabel');
    if (pinLabel) {
        pinLabel.textContent = pinnedChats.includes(currentChatId) ? 'Открепить чат' : 'Закрепить чат';
    }
}

function openSearchModal() {
    if (!currentChatId) {
        showToast('Сначала выберите чат', 'error');
        return;
    }
    document.getElementById('searchModal').classList.add('show');
    document.getElementById('searchInput').value = '';
    document.getElementById('searchResults').innerHTML = '';
    document.getElementById('searchInput').focus();
}

function closeSearchModal() {
    document.getElementById('searchModal').classList.remove('show');
}

function searchMessages(text) {
    var results = document.getElementById('searchResults');
    if (!text.trim()) {
        results.innerHTML = '';
        return;
    }
    var found = currentMessages.filter(msg => 
        msg.text && msg.text.toLowerCase().includes(text.toLowerCase())
    );
    if (found.length === 0) {
        results.innerHTML = '<div style="color:var(--text-muted);padding:10px;text-align:center;">Сообщений не найдено</div>';
        return;
    }
    results.innerHTML = found.map(msg => {
        var author = msg.author || 'Пользователь';
        var time = new Date(msg.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        var preview = msg.text.length > 60 ? msg.text.slice(0,60) + '...' : msg.text;
        return `<div class="search-result-item" onclick="scrollToMessage(${msg.id})">
            <strong>${author}</strong> <span style="color:var(--text-muted);font-size:11px;">${time}</span>
            <div class="search-result-preview">${preview}</div>
        </div>`;
    }).join('');
}

function scrollToMessage(messageId) {
    closeSearchModal();
    var el = document.querySelector(`.message-item[data-id="${messageId}"]`);
    if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.style.transition = 'background 0.3s';
        el.style.background = 'rgba(247,183,49,0.15)';
        setTimeout(function() {
            el.style.background = '';
        }, 2000);
    } else {
        showToast('Сообщение не найдено в текущем чате', 'info');
    }
}

function showAttachments() {
    if (!currentChatId) {
        showToast('Сначала выберите чат', 'error');
        return;
    }
    var grid = document.getElementById('attachmentsGrid');
    var images = currentMessages.filter(msg => msg.has_image && msg.image_name);
    if (images.length === 0) {
        grid.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:20px;">Нет вложений в этом чате</div>';
    } else {
        var html = '';
        images.forEach((msg, idx) => {
            var imgId = msg.id;
            html += `<div class="attachment-item" onclick="openGalleryFromAttachments(${idx})" data-id="${imgId}">
                <img data-message-id="${imgId}" loading="lazy" style="width:100%;height:100%;object-fit:cover;border-radius:6px;">
                <div class="no-image" style="display:none;"><span>${msg.image_name}</span></div>
            </div>`;
        });
        grid.innerHTML = html;
        var items = grid.querySelectorAll('.attachment-item img[data-message-id]');
        items.forEach(function(img) {
            var msgId = img.getAttribute('data-message-id');
            if (imageCache[msgId]) {
                img.src = imageCache[msgId];
                img.style.display = 'block';
                return;
            }
            fetch('/api/messages/' + msgId + '/image', { credentials: 'include' })
                .then(r => {
                    if (!r.ok) throw new Error('Ошибка: ' + r.status);
                    return r.blob();
                })
                .then(blob => {
                    var url = URL.createObjectURL(blob);
                    imageCache[msgId] = url;
                    img.src = url;
                    img.style.display = 'block';
                })
                .catch(err => {
                    console.error('Ошибка загрузки вложения', err);
                    img.style.display = 'none';
                    var parent = img.parentElement;
                    if (parent) {
                        var placeholder = parent.querySelector('.no-image');
                        if (placeholder) placeholder.style.display = 'flex';
                    }
                });
        });
    }
    document.getElementById('attachmentsModal').classList.add('show');
}

function closeAttachmentsModal() {
    document.getElementById('attachmentsModal').classList.remove('show');
}

function openGalleryFromAttachments(index) {
    var imageMsgs = currentMessages.filter(msg => msg.has_image && msg.image_name);
    if (imageMsgs.length === 0) return;
    galleryImages = imageMsgs.map(msg => ({ id: msg.id, url: imageCache[msg.id] || null }));
    closeAttachmentsModal();
    openGallery(index);
}

function onFileSelected(input) {
    var file = input.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function(e) {
        var previewContainer = document.getElementById('filePreviewContainer');
        var previewImg = document.getElementById('filePreviewImg');
        var previewName = document.getElementById('filePreviewName');
        if (previewContainer) previewContainer.style.display = 'block';
        if (previewImg) previewImg.src = e.target.result;
        if (previewName) previewName.textContent = file.name;
        showToast('📎 ' + file.name, 'info');
    };
    reader.readAsDataURL(file);
}

function clearFilePreview() {
    var previewContainer = document.getElementById('filePreviewContainer');
    var previewImg = document.getElementById('filePreviewImg');
    var fileInput = document.getElementById('fileInput');
    if (previewContainer) previewContainer.style.display = 'none';
    if (previewImg) previewImg.src = '';
    if (fileInput) fileInput.value = '';
}

function sendMessage() {
    var input = document.getElementById('chatMessageInput');
    var fileInput = document.getElementById('fileInput');
    var text = input.value.trim();
    var file = fileInput.files[0];
    if (!text && !file) {
        showToast('Введите текст или выберите изображение', 'error');
        return;
    }
    if (!currentChatId || !currentUserId) {
        showToast('Не удалось отправить', 'error');
        return;
    }
    var formData = new FormData();
    if (text) formData.append('text', text);
    if (file) formData.append('image', file);
    var btn = input.parentElement.querySelector('button');
    if (btn) btn.disabled = true;
    fetch('/api/chats/' + currentChatId + '/messages', {
        method: 'POST',
        credentials: 'include',
        body: formData
    })
    .then(r => r.json())
    .then(result => {
        if (result && result.success) {
            input.value = '';
            clearFilePreview();
            refreshMessages(currentChatId);
            loadChats();
        } else {
            showToast('Ошибка: ' + (result?.error || 'неизвестная'), 'error');
        }
    })
    .catch(() => showToast('Ошибка соединения', 'error'))
    .finally(() => { if (btn) btn.disabled = false; });
}

function openGallery(index) {
    if (galleryImages.length === 0) return;
    galleryIndex = index;
    var overlay = document.getElementById('imageGallery');
    var img = document.getElementById('galleryImage');
    var counter = document.getElementById('galleryCounter');
    if (!overlay || !img) return;
    var item = galleryImages[galleryIndex];
    if (item.url) {
        img.src = item.url;
    } else {
        var msgId = item.id;
        if (imageCache[msgId]) {
            img.src = imageCache[msgId];
            item.url = imageCache[msgId];
        } else {
            img.src = '';
            fetch('/api/messages/' + msgId + '/image', { credentials: 'include' })
                .then(r => {
                    if (!r.ok) throw new Error('Ошибка: ' + r.status);
                    return r.blob();
                })
                .then(blob => {
                    var url = URL.createObjectURL(blob);
                    imageCache[msgId] = url;
                    item.url = url;
                    img.src = url;
                })
                .catch(err => {
                    console.error('Ошибка загрузки изображения для галереи', err);
                    img.alt = 'Ошибка загрузки';
                });
        }
    }
    counter.textContent = `${galleryIndex+1} / ${galleryImages.length}`;
    overlay.style.display = 'flex';
}

function closeGallery() {
    var overlay = document.getElementById('imageGallery');
    if (overlay) overlay.style.display = 'none';
}

function nextImage() {
    if (galleryImages.length === 0) return;
    galleryIndex = (galleryIndex + 1) % galleryImages.length;
    var img = document.getElementById('galleryImage');
    var counter = document.getElementById('galleryCounter');
    if (img) {
        var item = galleryImages[galleryIndex];
        if (item.url) {
            img.src = item.url;
        } else {
            var msgId = item.id;
            if (imageCache[msgId]) {
                img.src = imageCache[msgId];
                item.url = imageCache[msgId];
            } else {
                img.src = '';
                fetch('/api/messages/' + msgId + '/image', { credentials: 'include' })
                    .then(r => r.blob())
                    .then(blob => {
                        var url = URL.createObjectURL(blob);
                        imageCache[msgId] = url;
                        item.url = url;
                        img.src = url;
                    })
                    .catch(err => console.error('Ошибка загрузки', err));
            }
        }
    }
    if (counter) counter.textContent = `${galleryIndex+1} / ${galleryImages.length}`;
}

function prevImage() {
    if (galleryImages.length === 0) return;
    galleryIndex = (galleryIndex - 1 + galleryImages.length) % galleryImages.length;
    var img = document.getElementById('galleryImage');
    var counter = document.getElementById('galleryCounter');
    if (img) {
        var item = galleryImages[galleryIndex];
        if (item.url) {
            img.src = item.url;
        } else {
            var msgId = item.id;
            if (imageCache[msgId]) {
                img.src = imageCache[msgId];
                item.url = imageCache[msgId];
            } else {
                img.src = '';
                fetch('/api/messages/' + msgId + '/image', { credentials: 'include' })
                    .then(r => r.blob())
                    .then(blob => {
                        var url = URL.createObjectURL(blob);
                        imageCache[msgId] = url;
                        item.url = url;
                        img.src = url;
                    })
                    .catch(err => console.error('Ошибка загрузки', err));
            }
        }
    }
    if (counter) counter.textContent = `${galleryIndex+1} / ${galleryImages.length}`;
}

function toggleSelectMode() {
    selectMode = !selectMode;
    if (!selectMode) {
        selectedMessages = {};
    }
    if (currentChatId) renderMessages(currentChatId);
}

function toggleSelectMessage(messageId) {
    if (selectedMessages[messageId]) {
        delete selectedMessages[messageId];
    } else {
        selectedMessages[messageId] = true;
    }
    updateSelectionCounter();
    var checkbox = document.querySelector(`.msg-select-checkbox[data-id="${messageId}"]`);
    if (checkbox) checkbox.checked = !!selectedMessages[messageId];
}

function updateSelectionCounter() {
    var count = Object.keys(selectedMessages).length;
    var el = document.getElementById('selectedCount');
    if (el) el.textContent = count > 0 ? `Выбрано: ${count}` : '';
    var actions = document.getElementById('bulkActions');
    if (actions) actions.style.display = count > 0 ? 'flex' : 'none';
}

function bulkDelete() {
    var ids = Object.keys(selectedMessages).map(Number);
    if (ids.length === 0) return;
    if (!confirm(`Удалить ${ids.length} сообщений?`)) return;
    fetch('/api/messages/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message_ids: ids })
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('✅ Сообщения удалены', 'success');
            selectedMessages = {};
            selectMode = false;
            refreshMessages(currentChatId);
            loadChats();
        } else {
            showToast('Ошибка удаления', 'error');
        }
    });
}

function bulkImportant() {
    var ids = Object.keys(selectedMessages).map(Number);
    if (ids.length === 0) return;
    fetch('/api/messages/bulk-important', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message_ids: ids })
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('✅ Статус важности обновлён', 'success');
            selectedMessages = {};
            selectMode = false;
            refreshMessages(currentChatId);
        } else {
            showToast('Ошибка', 'error');
        }
    });
}

function bulkForward() {
    var ids = Object.keys(selectedMessages).map(Number);
    if (ids.length === 0) return;
    openChatSelectorModal(ids);
}

function toggleImportantMessage(messageId) {
    fetch('/api/messages/' + messageId + '/important', {
        method: 'POST'
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            refreshMessages(currentChatId);
        }
    });
}

function toggleFavoriteMessage(messageId) {
    fetch('/api/messages/' + messageId + '/favorite', {
        method: 'POST'
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            var isFavorited = result.favorited;
            if (isFavorited) {
                showToast('✅ Добавлено в избранное', 'success');
                // Находим чат "Избранное" (self) для текущего пользователя
                apiGet('/api/chats')
                    .then(chats => {
                        var selfChat = chats.find(c => c.type === 'self');
                        if (selfChat) {
                            // Отправляем копию сообщения в чат "Избранное"
                            fetch('/api/messages/' + messageId + '/forward', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ chat_id: selfChat.id, comment: 'Избранное' })
                            })
                            .then(r => r.json())
                            .then(fwdResult => {
                                if (fwdResult.success) {
                                    loadChats(); // обновляем список чатов
                                }
                            })
                            .catch(() => {});
                        } else {
                            // Если чат "Избранное" не найден, создаём его
                            apiPost('/api/chats', { type: 'self', members: [] })
                                .then(createResult => {
                                    if (createResult && createResult.success) {
                                        showToast('Чат "Избранное" создан', 'success');
                                        loadChats();
                                        // Повторно отправляем в избранное
                                        setTimeout(function() {
                                            toggleFavoriteMessage(messageId);
                                        }, 500);
                                    }
                                });
                        }
                    })
                    .catch(() => {});
            } else {
                showToast('🗑 Удалено из избранного', 'success');
            }
            refreshMessages(currentChatId);
            loadFavorites();
        }
    });
}

function loadFavorites() {
    apiGet('/api/favorites')
        .then(data => {
            window.favorites = data || [];
        });
}

function deleteMessage(messageId) {
    if (!confirm('Удалить сообщение?')) return;
    fetch('/api/messages/' + messageId + '/delete', {
        method: 'POST'
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('🗑 Сообщение удалено', 'success');
            refreshMessages(currentChatId);
            loadChats();
        } else {
            showToast('Ошибка удаления', 'error');
        }
    });
}

function reportMessage(messageId) {
    var reason = prompt('Укажите причину жалобы:');
    if (reason === null || reason.trim() === '') return;
    fetch('/api/messages/' + messageId + '/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim() })
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('✅ Жалоба отправлена', 'success');
        } else {
            showToast('Ошибка отправки жалобы', 'error');
        }
    });
}

function openCreateChatModal() {
    if (!currentUserId) return showToast('Подождите, пользователь ещё не загружен', 'info');
    apiGet('/api/users/chat-list')
        .then(users => {
            var select = document.getElementById('chatMembers');
            if (!select) return;
            select.innerHTML = '';
            users.forEach(u => {
                var name = u.display_name || u.username;
                select.innerHTML += `<option value="${u.id}">${name}</option>`;
            });
            document.getElementById('createChatModal').classList.add('show');
            var searchInput = document.getElementById('chatMemberSearch');
            if (searchInput) {
                searchInput.value = '';
                searchInput.oninput = function() {
                    var search = this.value.toLowerCase();
                    var options = select.options;
                    for (var i = 0; i < options.length; i++) {
                        var text = options[i].text.toLowerCase();
                        options[i].style.display = text.includes(search) ? '' : 'none';
                    }
                };
            }
        })
        .catch(() => showToast('Ошибка загрузки пользователей', 'error'));
}

function closeCreateChatModal() {
    document.getElementById('createChatModal').classList.remove('show');
    var searchInput = document.getElementById('chatMemberSearch');
    if (searchInput) searchInput.value = '';
}

function createChat(e) {
    e.preventDefault();
    var name = document.getElementById('chatName').value.trim();
    var select = document.getElementById('chatMembers');
    var memberIds = Array.from(select.selectedOptions).map(o => parseInt(o.value));
    if (memberIds.length === 0) {
        showToast('Выберите хотя бы одного участника', 'error');
        return;
    }
    apiPost('/api/chats', { name: name, members: memberIds })
        .then(result => {
            if (result && result.success) {
                closeCreateChatModal();
                showToast(result.existing ? 'Чат уже существует' : 'Чат создан', result.existing ? 'info' : 'success');
                loadChats();
                setTimeout(() => selectChat(result.id), 300);
            } else {
                showToast('Ошибка: ' + (result?.error || 'неизвестная'), 'error');
            }
        })
        .catch(() => showToast('Ошибка соединения', 'error'));
}

function clearChatHistory() {
    if (!currentChatId) {
        showToast('Сначала выберите чат', 'error');
        return;
    }
    if (!confirm('Очистить всю историю сообщений в этом чате?')) return;
    
    fetch('/api/chats/' + currentChatId + '/clear', {
        method: 'DELETE',
        credentials: 'include'
    })
    .then(r => r.json())
    .then(result => {
        if (result.success) {
            showToast('🧹 История чата очищена', 'success');
            delete messagesCache[currentChatId];
            currentMessages = [];
            renderMessages(currentChatId);
        } else {
            showToast('Ошибка очистки истории: ' + (result.error || 'неизвестная'), 'error');
        }
    })
    .catch(() => showToast('Ошибка соединения', 'error'));
}

// Экспорт
window.initChat = initChat;
window.selectChat = selectChat;
window.sendMessage = sendMessage;
window.openCreateChatModal = openCreateChatModal;
window.closeCreateChatModal = closeCreateChatModal;
window.createChat = createChat;
window.loadChats = loadChats;
window.loadMessages = loadMessages;
window.refreshMessages = refreshMessages;
window.renderMessages = renderMessages;
window.onFileSelected = onFileSelected;
window.clearFilePreview = clearFilePreview;
window.openGallery = openGallery;
window.closeGallery = closeGallery;
window.nextImage = nextImage;
window.prevImage = prevImage;
window.toggleSelectMode = toggleSelectMode;
window.toggleSelectMessage = toggleSelectMessage;
window.bulkDelete = bulkDelete;
window.bulkImportant = bulkImportant;
window.bulkForward = bulkForward;
window.forwardMessage = forwardMessage;
window.openChatSelectorModal = openChatSelectorModal;
window.closeForwardModal = closeForwardModal;
window.forwardToChat = forwardToChat;
window.toggleImportantMessage = toggleImportantMessage;
window.toggleFavoriteMessage = toggleFavoriteMessage;
window.deleteMessage = deleteMessage;
window.reportMessage = reportMessage;
window.loadFavorites = loadFavorites;
window.deleteChat = deleteChat;
window.clearChatHistory = clearChatHistory;
window.closeChatOnMobile = closeChatOnMobile;
window.showAttachments = showAttachments;
window.closeAttachmentsModal = closeAttachmentsModal;
window.openGalleryFromAttachments = openGalleryFromAttachments;
window.openSearchModal = openSearchModal;
window.closeSearchModal = closeSearchModal;
window.searchMessages = searchMessages;
window.scrollToMessage = scrollToMessage;
window.togglePinChat = togglePinChat;
window.toggleMsgDropdown = toggleMsgDropdown;
window.closeMsgDropdown = closeMsgDropdown;
window.openEditMessageModal = openEditMessageModal;
window.closeEditMessageModal = closeEditMessageModal;
window.saveMessageEdit = saveMessageEdit;
window.openEditChatModal = openEditChatModal;
window.closeEditChatModal = closeEditChatModal;
window.saveChatEdit = saveChatEdit;
window.previewChatAvatar = previewChatAvatar;
window.removeChatAvatar = removeChatAvatar;
window.positionChatMenuDropdown = positionChatMenuDropdown;
window.loadMessageImages = loadMessageImages;
window.isMobile = isMobile;

console.log('✅ chat.js загружен (с полным функционалом)');