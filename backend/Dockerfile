
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir --timeout 10 --retries 1 --index-url https://pypi.tuna.tsinghua.edu.cn/simple -r requirements.txt

COPY app.py .
COPY summary.py .

EXPOSE 5000

CMD ["python", "app.py"]
