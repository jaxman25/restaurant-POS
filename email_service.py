# email_service.py - Email Notification Service
import smtplib
import logging
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from email.mime.base import MIMEBase
from email import encoders
from datetime import datetime
import os
import json

logger = logging.getLogger(__name__)

class EmailService:
    """Email notification service for order confirmations and reports"""
    
    def __init__(self):
        self.smtp_server = os.getenv('SMTP_SERVER', 'smtp.gmail.com')
        self.smtp_port = int(os.getenv('SMTP_PORT', 587))
        self.smtp_user = os.getenv('SMTP_USER', '')
        self.smtp_password = os.getenv('SMTP_PASSWORD', '')
        self.from_email = os.getenv('FROM_EMAIL', self.smtp_user)
        self.enabled = bool(self.smtp_user and self.smtp_password)
        
        if not self.enabled:
            logger.warning("Email service not configured. Set SMTP_USER and SMTP_PASSWORD in .env")
    
    def send_email(self, to_email, subject, html_content, text_content=None, attachments=None):
        """Send email with HTML content"""
        if not self.enabled:
            logger.warning("Email service disabled. Skipping email send.")
            return False
        
        try:
            msg = MIMEMultipart('alternative')
            msg['Subject'] = subject
            msg['From'] = self.from_email
            msg['To'] = to_email
            msg['Date'] = datetime.now().strftime('%a, %d %b %Y %H:%M:%S %z')
            
            # Add plain text version
            if text_content:
                part_text = MIMEText(text_content, 'plain')
                msg.attach(part_text)
            
            # Add HTML version
            part_html = MIMEText(html_content, 'html')
            msg.attach(part_html)
            
            # Add attachments
            if attachments:
                for filepath, filename in attachments:
                    with open(filepath, 'rb') as f:
                        part = MIMEBase('application', 'octet-stream')
                        part.set_payload(f.read())
                        encoders.encode_base64(part)
                        part.add_header(
                            'Content-Disposition',
                            f'attachment; filename="{filename}"'
                        )
                        msg.attach(part)
            
            # Send email
            with smtplib.SMTP(self.smtp_server, self.smtp_port) as server:
                server.starttls()
                server.login(self.smtp_user, self.smtp_password)
                server.send_message(msg)
            
            logger.info(f"✅ Email sent to {to_email}")
            return True
            
        except Exception as e:
            logger.error(f"❌ Failed to send email: {e}")
            return False
    
    def send_order_confirmation(self, order, customer_email, customer_name, restaurant_info):
        """Send order confirmation email"""
        if not customer_email:
            return False
        
        # Build items HTML
        items_html = ''
        for item in order.get('items', []):
            qty = item.get('quantity', 1)
            price = item.get('price', 0)
            items_html += f"""
            <tr>
                <td style="padding: 8px; border-bottom: 1px solid #eee;">{item.get('name')}</td>
                <td style="padding: 8px; text-align: center; border-bottom: 1px solid #eee;">{qty}</td>
                <td style="padding: 8px; text-align: right; border-bottom: 1px solid #eee;">{price * qty:.2f}</td>
            </tr>
            """
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Order Confirmation</title>
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background: linear-gradient(135deg, #2c3e50 0%, #3498db 100%); color: white; padding: 30px 20px; text-align: center; border-radius: 8px 8px 0 0; }}
                .content {{ background: white; padding: 30px; border-radius: 0 0 8px 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }}
                .order-details {{ background: #f8f9fa; padding: 20px; margin: 20px 0; border-radius: 8px; }}
                .item-table {{ width: 100%; border-collapse: collapse; margin: 15px 0; }}
                .item-table th {{ background: #2c3e50; color: white; padding: 10px; text-align: left; }}
                .total {{ font-size: 20px; font-weight: bold; color: #27ae60; margin-top: 20px; padding-top: 10px; border-top: 2px solid #eee; text-align: right; }}
                .footer {{ text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #eee; font-size: 12px; color: #7f8c8d; }}
                .button {{ display: inline-block; background: #3498db; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; margin-top: 20px; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h2>{restaurant_info.get('name', 'Restaurant')}</h2>
                    <p>Order Confirmation</p>
                </div>
                
                <div class="content">
                    <p>Dear {customer_name},</p>
                    <p>Thank you for your order! Your order has been received and is being prepared.</p>
                    
                    <div class="order-details">
                        <h3>Order #{order.get('id')}</h3>
                        <p><strong>Order Date:</strong> {datetime.now().strftime('%Y-%m-%d %H:%M')}</p>
                        <p><strong>Table/Type:</strong> {order.get('table', 'Takeout')}</p>
                        <p><strong>Payment Method:</strong> {order.get('paymentMethod', 'Cash').upper()}</p>
                        
                        <table class="item-table">
                            <thead>
                                <tr><th>Item</th><th>Qty</th><th>Price</th></tr>
                            </thead>
                            <tbody>
                                {items_html}
                            </tbody>
                        </table>
                        
                        <div class="total">
                            <p><strong>Subtotal:</strong> {order.get('subtotal', 0):.2f}</p>
                            {f'<p><strong>Discount:</strong> -{order.get("discount", 0):.2f}</p>' if order.get('discount', 0) > 0 else ''}
                            <p><strong>Tax:</strong> {order.get('tax', 0):.2f}</p>
                            {f'<p><strong>Tip:</strong> {order.get("tip", 0):.2f}</p>' if order.get('tip', 0) > 0 else ''}
                            <p><strong style="font-size: 24px;">Total: {order.get('total', 0):.2f}</strong></p>
                        </div>
                    </div>
                    
                    <p>You can view your order status in the POS system.</p>
                    <p>Thank you for choosing {restaurant_info.get('name', 'Restaurant')}!</p>
                    
                    <div style="text-align: center;">
                        <a href="#" class="button">View Order Status</a>
                    </div>
                </div>
                
                <div class="footer">
                    <p>{restaurant_info.get('name', 'Restaurant')}<br>
                    {restaurant_info.get('address', '')}<br>
                    {restaurant_info.get('phone', '')}</p>
                    <p>&copy; {datetime.now().year} All rights reserved.</p>
                </div>
            </div>
        </body>
        </html>
        """
        
        subject = f"Order Confirmation #{order.get('id')} - {restaurant_info.get('name', 'Restaurant')}"
        
        return self.send_email(customer_email, subject, html_content)
    
    def send_daily_sales_report(self, report_data, admin_email, restaurant_info):
        """Send daily sales report email"""
        if not admin_email:
            return False
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <title>Daily Sales Report</title>
            <style>
                body {{ font-family: Arial, sans-serif; margin: 0; padding: 20px; }}
                .container {{ max-width: 800px; margin: 0 auto; background: white; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }}
                .header {{ background: #2c3e50; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }}
                .content {{ padding: 20px; }}
                .stats {{ display: flex; justify-content: space-between; margin: 20px 0; }}
                .stat-card {{ background: #f8f9fa; padding: 15px; border-radius: 8px; text-align: center; flex: 1; margin: 0 5px; }}
                .stat-value {{ font-size: 28px; font-weight: bold; color: #2c3e50; }}
                .stat-label {{ font-size: 12px; color: #7f8c8d; margin-top: 5px; }}
                table {{ width: 100%; border-collapse: collapse; margin-top: 20px; }}
                th, td {{ padding: 10px; text-align: left; border-bottom: 1px solid #eee; }}
                th {{ background: #f8f9fa; font-weight: bold; }}
                .footer {{ text-align: center; padding: 20px; font-size: 12px; color: #7f8c8d; border-top: 1px solid #eee; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h2>{restaurant_info.get('name', 'Restaurant')}</h2>
                    <p>Daily Sales Report - {datetime.now().strftime('%Y-%m-%d')}</p>
                </div>
                
                <div class="content">
                    <div class="stats">
                        <div class="stat-card">
                            <div class="stat-value">{report_data.get('total_sales', 0):.2f}</div>
                            <div class="stat-label">Total Sales</div>
                        </div>
                        <div class="stat-card">
                            <div class="stat-value">{report_data.get('total_orders', 0)}</div>
                            <div class="stat-label">Total Orders</div>
                        </div>
                        <div class="stat-card">
                            <div class="stat-value">{report_data.get('avg_order', 0):.2f}</div>
                            <div class="stat-label">Avg Order Value</div>
                        </div>
                    </div>
                    
                    <h3>Top Selling Items</h3>
                    <table>
                        <thead>
                            <tr><th>Item</th><th>Quantity</th><th>Revenue</th></tr>
                        </thead>
                        <tbody>
                            {''.join([f'<tr><td>{item["name"]}</td><td>{item["quantity"]}</td><td>{item["revenue"]:.2f}</td></tr>' for item in report_data.get('top_items', [])[:5]])}
                        </tbody>
                    </table>
                </div>
                
                <div class="footer">
                    <p>This is an automated report. Please do not reply.</p>
                </div>
            </div>
        </body>
        </html>
        """
        
        subject = f"Daily Sales Report - {datetime.now().strftime('%Y-%m-%d')}"
        
        return self.send_email(admin_email, subject, html_content)

# Global email service instance
email_service = EmailService()