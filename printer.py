#ESC/POS Thermal Printer Handler
import logging
import socket
import time
from datetime import datetime

logger = logging.getLogger(__name__)

class ESCPOSPrinter:
    """ESC/POS Thermal Printer Handler with raw commands"""
    
    # ESC/POS Commands
    ESC = b'\x1B'
    GS = b'\x1D'
    LF = b'\x0A'
    
    # Text formatting
    INIT = ESC + b'@'
    BOLD_ON = ESC + b'E' + b'\x01'
    BOLD_OFF = ESC + b'E' + b'\x00'
    DOUBLE_HEIGHT_ON = ESC + b'!' + b'\x10'
    DOUBLE_HEIGHT_OFF = ESC + b'!' + b'\x00'
    ALIGN_LEFT = ESC + b'a' + b'\x00'
    ALIGN_CENTER = ESC + b'a' + b'\x01'
    ALIGN_RIGHT = ESC + b'a' + b'\x02'
    
    # Paper cutting
    PAPER_CUT = GS + b'V' + b'\x01'
    PAPER_CUT_PARTIAL = GS + b'V' + b'\x00'
    
    # Barcode
    BARCODE_CODE128 = GS + b'k' + b'\x69'
    
    def __init__(self, settings):
        self.settings = settings
        self.connection = None
        self.connect()
    
    def connect(self):
        """Connect to printer based on settings"""
        try:
            printer_type = self.settings.get('type', 'none')
            
            if printer_type == 'network':
                ip = self.settings.get('ip', '192.168.1.100')
                port = int(self.settings.get('port', 9100))
                self.connection = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                self.connection.settimeout(5)
                self.connection.connect((ip, port))
                logger.info(f"✅ Network printer connected to {ip}:{port}")
                
            elif printer_type == 'usb':
                # USB printing via Python-escpos or direct USB
                try:
                    import usb.core
                    import usb.util
                    
                    vid = int(self.settings.get('vid', '0x0416'), 16)
                    pid = int(self.settings.get('pid', '0x5011'), 16)
                    
                    device = usb.core.find(idVendor=vid, idProduct=pid)
                    if device:
                        device.set_configuration()
                        self.connection = device
                        logger.info(f"✅ USB printer connected")
                    else:
                        logger.warning("USB printer not found")
                        self.connection = None
                except ImportError:
                    logger.warning("PyUSB not installed. USB printing not available.")
                    self.connection = None
                    
            elif printer_type == 'none':
                self.connection = None
                logger.info("No printer configured")
                
        except Exception as e:
            logger.error(f"❌ Printer connection failed: {e}")
            self.connection = None
    
    def _write(self, data):
        """Write raw data to printer"""
        if not self.connection:
            return False
        
        try:
            if isinstance(self.connection, socket.socket):
                self.connection.send(data)
            elif hasattr(self.connection, 'write'):
                self.connection.write(data)
            return True
        except Exception as e:
            logger.error(f"Printer write error: {e}")
            return False
    
    def init(self):
        """Initialize printer"""
        return self._write(self.INIT)
    
    def set_bold(self, enable=True):
        """Set bold text"""
        return self._write(self.BOLD_ON if enable else self.BOLD_OFF)
    
    def set_double_height(self, enable=True):
        """Set double height text"""
        return self._write(self.DOUBLE_HEIGHT_ON if enable else self.DOUBLE_HEIGHT_OFF)
    
    def set_align(self, align='left'):
        """Set text alignment"""
        if align == 'left':
            return self._write(self.ALIGN_LEFT)
        elif align == 'center':
            return self._write(self.ALIGN_CENTER)
        elif align == 'right':
            return self._write(self.ALIGN_RIGHT)
        return True
    
    def text(self, text):
        """Print text"""
        return self._write(text.encode('cp437', errors='replace'))
    
    def text_line(self, text):
        """Print text with newline"""
        return self._write((text + '\n').encode('cp437', errors='replace'))
    
    def cut(self, full=True):
        """Cut paper"""
        return self._write(self.PAPER_CUT if full else self.PAPER_CUT_PARTIAL)
    
    def print_receipt(self, order, restaurant):
        """Print full receipt"""
        if not self.connection:
            logger.warning("No printer available")
            return False
        
        try:
            self.init()
            time.sleep(0.1)
            
            # Restaurant header
            self.set_align('center')
            self.set_bold(True)
            self.set_double_height(True)
            self.text_line(restaurant.get('name', 'Restaurant')[:32])
            self.set_bold(False)
            self.set_double_height(False)
            
            # Address
            address_parts = [
                restaurant.get('address', ''),
                restaurant.get('city', ''),
                restaurant.get('state', ''),
                restaurant.get('zip', '')
            ]
            address = ' '.join([p for p in address_parts if p])
            if address:
                self.text_line(address[:32])
            
            if restaurant.get('phone'):
                self.text_line(f"Tel: {restaurant.get('phone')}")
            
            self.text_line('-' * 32)
            
            # Order info
            self.set_align('left')
            self.text_line(f"Order #: {order.get('id')}")
            self.text_line(f"Table: {order.get('table', 'Takeout')}")
            self.text_line(f"Staff: {order.get('staff', '')}")
            self.text_line(f"Date: {datetime.now().strftime('%Y-%m-%d %H:%M')}")
            
            self.text_line('-' * 32)
            
            # Items header
            self.set_bold(True)
            self.text_line(f"{'Item':<20}{'Qty':>4}{'Price':>8}")
            self.set_bold(False)
            self.text_line('-' * 32)
            
            # Items
            for item in order.get('items', []):
                name = item.get('name', '')[:20]
                qty = item.get('quantity', 1)
                price = item.get('price', 0) * qty
                self.text_line(f"{name:<20}{qty:>4}{price:>8.2f}")
            
            self.text_line('-' * 32)
            
            # Totals
            self.text_line(f"{'Subtotal:':<24}{order.get('subtotal', 0):>8.2f}")
            
            if order.get('discount', 0) > 0:
                self.text_line(f"{'Discount:':<24}-{order.get('discount', 0):>7.2f}")
            
            self.text_line(f"{'Tax:':<24}{order.get('tax', 0):>8.2f}")
            
            if order.get('tip', 0) > 0:
                self.text_line(f"{'Tip:':<24}{order.get('tip', 0):>8.2f}")
            
            self.set_bold(True)
            self.text_line(f"{'TOTAL:':<24}{order.get('total', 0):>8.2f}")
            self.set_bold(False)
            
            # Payment info
            if order.get('tendered', 0) > 0:
                self.text_line(f"{'Tendered:':<24}{order.get('tendered', 0):>8.2f}")
                self.text_line(f"{'Change:':<24}{order.get('change', 0):>8.2f}")
            
            self.text_line(f"Payment: {order.get('paymentMethod', 'Cash').upper()}")
            
            # Footer
            self.text_line('-' * 32)
            self.set_align('center')
            
            footer = restaurant.get('receiptFooter', 'Thank you for dining with us!')
            self.text_line(footer[:32])
            self.text_line('Thank you! Please come again')
            self.text_line('*' * 32)
            
            # Cut paper
            self.cut()
            
            logger.info(f"✅ Receipt printed for order #{order.get('id')}")
            return True
            
        except Exception as e:
            logger.error(f"❌ Receipt printing failed: {e}")
            return False
    
    def print_kitchen_ticket(self, order):
        """Print kitchen ticket"""
        if not self.connection:
            return False
        
        try:
            self.init()
            
            self.set_align('center')
            self.set_bold(True)
            self.set_double_height(True)
            self.text_line("KITCHEN TICKET")
            self.set_bold(False)
            self.set_double_height(False)
            
            self.text_line('-' * 32)
            
            self.set_align('left')
            self.text_line(f"Order #: {order.get('id')}")
            self.text_line(f"Table: {order.get('table', 'Takeout')}")
            self.text_line(f"Time: {datetime.now().strftime('%H:%M')}")
            self.text_line('-' * 32)
            
            self.set_bold(True)
            self.text_line("ITEMS TO PREPARE:")
            self.set_bold(False)
            
            for item in order.get('items', []):
                qty = item.get('quantity', 1)
                name = item.get('name', '')
                self.text_line(f"{qty}x {name}")
            
            self.text_line('-' * 32)
            
            self.set_align('center')
            self.text_line("🔥 FIRE UP 🔥")
            self.text_line('*' * 32)
            self.cut()
            
            logger.info(f"✅ Kitchen ticket printed for order #{order.get('id')}")
            return True
            
        except Exception as e:
            logger.error(f"❌ Kitchen ticket printing failed: {e}")
            return False

# Global printer instance
_printer = None

def get_printer():
    """Get printer instance (singleton)"""
    global _printer
    if _printer is None:
        # Load from localStorage or default
        import json
        try:
            with open('printer_config.json', 'r') as f:
                settings = json.load(f)
        except:
            settings = {
                'type': 'none',
                'ip': '192.168.1.100',
                'port': 9100,
                'vid': '0x0416',
                'pid': '0x5011'
            }
        _printer = ESCPOSPrinter(settings)
    return _printer