"""Socket.IO event handlers and outbound realtime emitters."""
from datetime import datetime

from flask import request, session
from flask_socketio import emit, join_room, leave_room

from app.extensions import socketio
from app.logging_config import logger
from db import get_db_connection, release_db_connection

@socketio.on('connect')
def handle_connect():
    """Handle client connection - join user and branch rooms"""
    try:
        user_id = session.get('user_id')
        branch_id = session.get('branch_id')
        
        if user_id:
            join_room(f'user_{user_id}')
            logger.info(f'📡 User {user_id} connected: {request.sid}')
        
        if branch_id:
            join_room(f'branch_{branch_id}')
            logger.info(f'📡 Branch {branch_id} room joined')
        
        emit('connected', {
            'status': 'connected',
            'user_id': user_id,
            'branch_id': branch_id,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        logger.error(f'Error in connect handler: {e}')


@socketio.on('disconnect')
def handle_disconnect():
    """Handle client disconnection"""
    logger.info(f'📡 Client disconnected: {request.sid}')


@socketio.on('join_kitchen')
def handle_join_kitchen(data):
    """Join kitchen room for real-time order updates"""
    branch_id = session.get('branch_id')
    if branch_id:
        join_room(f'kitchen_{branch_id}')
        emit('kitchen_joined', {
            'status': 'success',
            'branch_id': branch_id,
            'message': 'Joined kitchen room'
        })
        logger.info(f'📡 Kitchen room joined for branch {branch_id}')


@socketio.on('join_pos')
def handle_join_pos(data):
    """Join POS room for real-time menu/inventory updates"""
    branch_id = session.get('branch_id')
    if branch_id:
        join_room(f'pos_{branch_id}')
        emit('pos_joined', {
            'status': 'success',
            'branch_id': branch_id,
            'message': 'Joined POS room'
        })
        logger.info(f'📡 POS room joined for branch {branch_id}')


@socketio.on('leave_room')
def handle_leave_room(data):
    """Leave a specific room"""
    room = data.get('room')
    if room:
        leave_room(room)
        emit('room_left', {'room': room})


def emit_order_update(order_id, order_data, branch_id):
    """Emit order update to kitchen and POS rooms"""
    try:
        # Emit to kitchen room
        socketio.emit('new_order', {
            'order_id': order_id,
            'table': order_data.get('table'),
            'items': order_data.get('items'),
            'status': 'new',
            'time': order_data.get('time'),
            'staff': order_data.get('staff'),
            'timestamp': datetime.now().isoformat()
        }, room=f'kitchen_{branch_id}')
        
        # Emit to POS room for inventory updates
        socketio.emit('inventory_updated', {
            'order_id': order_id,
            'items': order_data.get('inventory_updates', [])
        }, room=f'pos_{branch_id}')
        
        logger.info(f'📡 Order update emitted for order {order_id}')
    except Exception as e:
        logger.error(f'Error emitting order update: {e}')


def emit_menu_update(branch_id):
    """Emit menu update to POS room"""
    socketio.emit('menu_updated', {
        'timestamp': datetime.now().isoformat(),
        'branch_id': branch_id
    }, room=f'pos_{branch_id}')


def emit_inventory_update(branch_id, inventory_data):
    """Emit inventory update to POS room"""
    socketio.emit('inventory_updated', {
        'data': inventory_data,
        'timestamp': datetime.now().isoformat()
    }, room=f'pos_{branch_id}')
