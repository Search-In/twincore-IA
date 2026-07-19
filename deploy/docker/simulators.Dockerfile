FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir paho-mqtt
COPY services/simulators .
CMD ["python","mqtt_fleet.py"]
