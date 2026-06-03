from django.db import migrations
import sys
import os

# system_prompts 在 chat/ 里，需要直接读，不能用相对 import
def _load_style_data():
    here = os.path.dirname(os.path.dirname(__file__))  # chat/
    sys.path.insert(0, here)
    from system_prompts import STYLE_PROMPTS, STYLE_META
    sys.path.pop(0)
    return STYLE_PROMPTS, STYLE_META


def seed(apps, schema_editor):
    Style = apps.get_model("chat", "Style")
    STYLE_PROMPTS, STYLE_META = _load_style_data()
    for style_id, prompt in STYLE_PROMPTS.items():
        meta = STYLE_META[style_id]
        Style.objects.get_or_create(
            id=style_id,
            defaults={
                "name": meta["name"],
                "color": meta["color"],
                "prompt": prompt,
                "is_custom": False,
            },
        )


def unseed(apps, schema_editor):
    Style = apps.get_model("chat", "Style")
    Style.objects.filter(is_custom=False).delete()


class Migration(migrations.Migration):
    dependencies = [("chat", "0001_initial")]
    operations = [migrations.RunPython(seed, unseed)]
