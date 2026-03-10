from flask import Flask, request, jsonify
import base64
import io
from PIL import Image
import ddddocr
import logging

app = Flask(__name__)

# 配置日志
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# 兼容 Pillow 新旧版本的常量（解决 ANTIALIAS/LANCZOS 问题）
if hasattr(Image, 'ANTIALIAS'):
    RESAMPLE_MODE = Image.ANTIALIAS
else:
    RESAMPLE_MODE = Image.LANCZOS
Image.ANTIALIAS = RESAMPLE_MODE  # 注入兼容，避免ddddocr内部报错

def get_ocr_instance():
    """兼容不同版本的ddddocr，自动匹配正确的类名"""
    try:
        # 尝试新版类名 Ddddocr（小写r）
        return ddddocr.Ddddocr()
    except AttributeError:
        try:
            # 尝试旧版类名 DdddOcr（大写R）
            return ddddocr.DdddOcr()
        except AttributeError:
            try:
                # 尝试最新精简版 DOCR/Ocr
                return ddddocr.DOCR()
            except AttributeError:
                return ddddocr.Ocr()

def decode_base64_image(base64_str):
    """解码 Base64 图片字符串，返回 PIL.Image 对象"""
    try:
        # 移除可能的 data:image/jpeg;base64, 前缀
        if "," in base64_str:
            base64_str = base64_str.split(",")[1]
        
        # 解码为二进制数据
        image_bytes = base64.b64decode(base64_str)
        
        # 转换为 PIL.Image（验证图片有效性）
        return Image.open(io.BytesIO(image_bytes))
    except Exception as e:
        logger.error(f"Base64 解码失败: {e}")
        raise ValueError("无效的 Base64 图片数据")

@app.route("/ocr", methods=["POST"])
def ocr_api():
    """OCR 识别接口"""
    try:
        # 获取请求数据
        data = request.get_json()
        if not data or "image" not in data:
            return jsonify({"error": "缺少 'image' 参数"}), 400
        
        # 解码图片
        image = decode_base64_image(data["image"])
        
        # 转换为 bytes 供 ddddocr 使用
        with io.BytesIO() as output:
            image.save(output, format="PNG")
            image_bytes = output.getvalue()
        
        # 兼容不同版本的OCR实例化
        ocr = get_ocr_instance()
        result = ocr.classification(image_bytes)
        
        return jsonify({"result": result})
    
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    except Exception as e:
        logger.error(f"OCR 处理异常: {e}")
        return jsonify({"error": f"服务器内部错误: {str(e)}"}), 500

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)