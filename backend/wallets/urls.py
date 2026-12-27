from django.urls import path
from . import views, credit_views, recovery

urlpatterns = [
    path("password-reset/", recovery.request_reset),
    path("password-reset/confirm/", recovery.confirm_reset),
    path("credit-requests/", credit_views.requests),
    path("credit-requests/<int:request_id>/update/", credit_views.update_request),
    path("admin/credit-requests/", credit_views.admin_requests),
    path("admin/credit-requests/<int:request_id>/review/", credit_views.review),
    path("admin/wallets/", credit_views.admin_wallets),
    path("admin/wallets/<int:wallet_id>/edit/", credit_views.edit),
    path("admin/wallets/<int:wallet_id>/audit/", credit_views.audit),
    path("session/", views.session),
    path("register/", views.register),
    path("login/", views.sign_in),
    path("logout/", views.sign_out),
    path("wallet/", views.summary),
    path("purchases/", views.purchase),
    path("repayments/", views.repay),
    path("refunds/", views.refund),
    path("statement/", views.statement),
    path("transactions/", views.history),
]
