# 页面视图，目前只有一个主页，左栏 + 右栏全在同一个模板里。

from django.shortcuts import render
from .models import Style


def index(request):
    """主页：把所有风格传给模板，用于新建对话时的风格选择。"""
    styles = Style.objects.all()
    return render(request, "chat/index.html", {"styles": styles})
