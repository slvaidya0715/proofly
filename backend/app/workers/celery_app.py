from celery import Celery
from app.core.config import settings

celery_app = Celery("podflow", broker=settings.REDIS_URL, backend=settings.REDIS_URL)
celery_app.conf.task_routes = {
    "app.workers.tasks.process_pod_ocr": {"queue": "ocr"},
    "app.workers.tasks.send_pod_reminder": {"queue": "notifications"},
}
