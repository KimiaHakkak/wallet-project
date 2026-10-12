from django.urls import path
from . import views

urlpatterns = [
    path("session/", views.session),
    path("register/", views.register),
    path("login/", views.sign_in),
    path("logout/", views.sign_out),
    path("wallet/", views.summary),
    path("purchases/", views.purchase),
    path("repayments/", views.repay),
    path("refunds/", views.refund),
    path("transactions/", views.history),
]
