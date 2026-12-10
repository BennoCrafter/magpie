FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py ./
COPY services services
COPY static static
ARG VERSION=dev
ENV MAGPIE_VERSION=$VERSION MAGPIE_DATA=/app/data PORT=8000 PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["python", "server.py"]
