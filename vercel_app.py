"""Flask entrypoint for Vercel; existing WSGI handler owns every route."""
from flask import Flask
from vercel_gateway import application

app = Flask(__name__, static_folder=None)
app.wsgi_app = application
