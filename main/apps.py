from django.apps import AppConfig


class MainConfig(AppConfig):
    name = 'main'

    def ready(self):
        from . import documents  # Registers legacy-file cleanup on document deletion.
